package main

import (
	"context"
	"encoding/xml"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"golang.org/x/text/encoding/charmap"
)

// https://www.cbr.ru/development/sxml/
type cbrClient struct {
	base string
	http *http.Client
}

func (c cbrClient) read(ctx context.Context, path string, result any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.base+path, nil)
	if err != nil {
		return err
	}
	response, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("CBR HTTP %d", response.StatusCode)
	}
	decoder := xml.NewDecoder(io.LimitReader(response.Body, 2<<20))
	decoder.CharsetReader = func(label string, r io.Reader) (io.Reader, error) {
		if !strings.EqualFold(label, "windows-1251") {
			return nil, fmt.Errorf("unexpected CBR encoding %q", label)
		}
		return charmap.Windows1251.NewDecoder().Reader(r), nil
	}
	return decoder.Decode(result)
}

// The latest bulletin can already contain tomorrow's quotes. Only use its IDs.
func (c cbrClient) codes(ctx context.Context) (map[string]string, error) {
	var data struct {
		XMLName xml.Name `xml:"ValCurs"`
		Valutes []struct {
			ID   string `xml:"ID,attr"`
			Code string `xml:"CharCode"`
		} `xml:"Valute"`
	}
	if err := c.read(ctx, "XML_daily.asp", &data); err != nil {
		return nil, err
	}
	ids := make(map[string]string)
	for _, row := range data.Valutes {
		ids[row.Code] = row.ID
	}
	return ids, nil
}

type quote struct {
	EffectiveDay string  `db:"effective_day"`
	Rubles       float64 `db:"rubles"`
}

const cbrDate = "02.01.2006"

func (c cbrClient) history(ctx context.Context, id string, from, to time.Time) (map[string]quote, error) {
	// Include the last publication preceding a holiday or the start of the year.
	start := from.AddDate(0, 0, -31)
	path := fmt.Sprintf("XML_dynamic.asp?date_req1=%s&date_req2=%s&VAL_NM_RQ=%s",
		start.Format("02/01/2006"), to.Format("02/01/2006"), url.QueryEscape(id))
	var data struct {
		XMLName xml.Name `xml:"ValCurs"`
		ID      string   `xml:"ID,attr"`
		From    string   `xml:"DateRange1,attr"`
		To      string   `xml:"DateRange2,attr"`
		Records []struct {
			Date    string `xml:"Date,attr"`
			Nominal int    `xml:"Nominal"`
			Value   string `xml:"Value"`
		} `xml:"Record"`
	}
	if err := c.read(ctx, path, &data); err != nil {
		return nil, err
	}
	if data.ID != id || data.From != start.Format(cbrDate) || data.To != to.Format(cbrDate) {
		return nil, fmt.Errorf("unexpected CBR series or date range for %s", id)
	}
	published := make(map[time.Time]float64)
	for _, record := range data.Records {
		date, err := time.Parse(cbrDate, record.Date)
		if err != nil || date.Before(start) || date.After(to) {
			return nil, fmt.Errorf("invalid CBR date %q", record.Date)
		}
		value, err := strconv.ParseFloat(strings.ReplaceAll(record.Value, ",", "."), 64)
		if err != nil || record.Nominal <= 0 || value <= 0 || math.IsNaN(value) || math.IsInf(value, 0) {
			return nil, fmt.Errorf("invalid CBR quote for %s on %s", id, record.Date)
		}
		published[date] = value / float64(record.Nominal)
	}
	daily := make(map[string]quote)
	var current quote
	var effective time.Time
	for day := start; !day.After(to); day = day.AddDate(0, 0, 1) {
		if value, ok := published[day]; ok {
			effective = day
			current = quote{day.Format(time.DateOnly), value}
		}
		if day.Before(from) {
			continue
		}
		if effective.IsZero() || day.Sub(effective) > 31*24*time.Hour {
			return nil, fmt.Errorf("missing CBR quote for %s on %s", id, day.Format(time.DateOnly))
		}
		daily[day.Format(time.DateOnly)] = current
	}
	return daily, nil
}
