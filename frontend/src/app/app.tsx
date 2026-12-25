import {Component, Match, Switch, createEffect, onMount} from "solid-js";
import {Navigation} from "@/components/navigation";
import {currentRoute, navigateTo} from "@/shared/routing";
import {DemoPage} from "@/pages/statistics/demo-page";
import {SettingsPage} from "@/pages/settings";
import {Space} from "@/components/ui/card";
import {ServicesPage} from "@/pages/services/services-list-page";
import {OnboardingPage} from "@/pages/onboarding/onboarding-page";
import {SyncPage} from "@/pages/sync/sync-page";
import {StatisticsPage} from "@/pages/statistics/statistics-page";
import {DataPage} from "@/pages/data/data-page";
import {AutomationPage} from "@/pages/automation/automation-page";
import {Toaster} from "solid-toast";
import {currentWidth, setCurrentWidth} from "@/shared/width";
import {useFullAppWindow} from "@/shared/open-finbase";
import {useThemeController} from "@/shared/theme";
import {FinbaseSessionGuard} from "@/shared/finbase/session-guard";


export const App: Component = () => {
    useThemeController();
    const fullApp = useFullAppWindow();
    onMount(() => {
        if (currentRoute() !== "demo" && currentRoute() !== "onboarding" && currentRoute() !== "sync"
            && localStorage.getItem('onboarding-completed') !== 'true') {
            navigateTo('onboarding');
        }
    });

    createEffect(() => {
        setCurrentWidth(fullApp() || currentRoute() === "sync" ? "100%" : "600px");
    });

    return (
        <div class="app-root min-h-screen" style={{width: currentWidth()}}>
            <Switch>
                <Match when={currentRoute() === "demo"}>
                    <DemoPage/>
                </Match>
                <Match when={currentRoute() === "onboarding"}>
                    <OnboardingPage/>
                </Match>
                <Match when={currentRoute() === "sync"}>
                    <SyncPage/>
                </Match>
                <Match when={true}>
                    <Navigation fullScreen={fullApp()}/>
                    <main class="app-main">
                        <Switch fallback={
                            <Space>
                                <div class="text-center py-8">
                                    <div class="text-gray-500 text-lg mb-2">Раздел не найден</div>
                                    <div class="text-sm text-gray-400">Текущий путь: {currentRoute()}</div>
                                </div>
                            </Space>
                        }>
                            <Match when={currentRoute() === "banks"}>
                                <ServicesPage kind="bank"/>
                            </Match>
                            <Match when={currentRoute() === "shops"}>
                                <ServicesPage kind="shop"/>
                            </Match>
                            <Match when={currentRoute() === "settings"}>
                                <SettingsPage/>
                            </Match>
                            <Match when={currentRoute() === "statistics"}>
                                <FinbaseSessionGuard><StatisticsPage/></FinbaseSessionGuard>
                            </Match>
                            <Match when={currentRoute() === "data"}>
                                <FinbaseSessionGuard><DataPage/></FinbaseSessionGuard>
                            </Match>
                            <Match when={currentRoute() === "automation"}>
                                <FinbaseSessionGuard><AutomationPage/></FinbaseSessionGuard>
                            </Match>
                        </Switch>
                    </main>
                </Match>
            </Switch>
            <Toaster position="top-center" toastOptions={{duration: 5000}}/>
        </div>
    );
};
