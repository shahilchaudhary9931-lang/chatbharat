import { useEffect } from "react";
import { UsernameGate } from "@/components/UsernameGate";
import { installUiFeedback } from "@/lib/ui-sound";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  HeadContent,
  Scripts,
  useRouterState,
} from "@tanstack/react-router";



import appCss from "../styles.css?url";
import { I18nProvider } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";
import { customThemeCss } from "@/lib/themes";
import { AppLockGate } from "@/components/AppLockGate";
import { CallProvider } from "@/lib/call";
import { AuthProvider } from "@/lib/auth";
import { MessageNotifier } from "@/components/MessageNotifier";
import { E2eeGate } from "@/components/E2eeGate";
import { OfflineSupport } from "@/components/OfflineSupport";
import { LoginWatcher } from "@/components/safety/LoginWatcher";
import { InstallAppPrompt } from "@/components/InstallAppPrompt";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: import("@tanstack/react-router").ErrorComponentProps) {
  console.error(error);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold text-foreground">Something went wrong</h1>
        <button
          onClick={reset}
          className="mt-4 inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          Try again
        </button>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    scripts: [
      {
        // Runs before the first paint. For the colour-wheel theme it also injects the theme CSS right away
        // (otherwise the page flashes the default colours until React starts).
        children:
          'try{var t=localStorage.getItem("cw_color_theme");if(t)document.documentElement.setAttribute("data-theme",t);if(localStorage.getItem("cw_theme")==="dark")document.documentElement.classList.add("dark");if(t==="custom"){var c=JSON.parse(localStorage.getItem("cw_custom_theme")||"null");if(c){var s=document.createElement("style");s.id="custom-theme-css";s.textContent=(' +
          customThemeCss.toString() +
          ')(c);document.head.appendChild(s)}}}catch(e){}',
      },
    ],
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, maximum-scale=1, interactive-widget=resizes-content" },
      { title: "kothrix — Simple, secure messaging" },
      { name: "description", content: "kothrix: a clean, modern bilingual (English / हिंदी) chat experience." },
      { name: "theme-color", content: "#FACC15" },
      { name: "application-name", content: "kothrix" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "kothrix" },
      { property: "og:title", content: "kothrix — Simple, secure messaging" },
      { name: "twitter:title", content: "kothrix — Simple, secure messaging" },
      { property: "og:description", content: "kothrix: a clean, modern bilingual (English / हिंदी) chat experience." },
      { name: "twitter:description", content: "kothrix: a clean, modern bilingual (English / हिंदी) chat experience." },
      { name: "twitter:card", content: "summary" },
      { property: "og:type", content: "website" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", href: "/icons/icon.svg", type: "image/svg+xml" },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="yellow" suppressHydrationWarning>
      <head><HeadContent /></head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => installUiFeedback(), []);
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <I18nProvider>
          <AuthProvider>
          <CallProvider>
          <div className="app-shell">
            <div key={pathname} className="anim-page">
              <Outlet />
            </div>
            <UsernameGate />
            <AppLockGate />
            <E2eeGate />
            <LoginWatcher />
            <OfflineSupport />
            <MessageNotifier />
            <InstallAppPrompt />
          </div>
          </CallProvider>
          </AuthProvider>
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

