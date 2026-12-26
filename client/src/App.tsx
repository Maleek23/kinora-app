// Reference: blueprint:javascript_auth_all_persistance
import { Switch, Route, Redirect, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/layout/ThemeProvider";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { startStoreSync } from "@/lib/native/store";
import { useLookSync } from "@/lib/lab/sync";
import { NavBar } from "@/components/layout/NavBar";
import { AppRoute, ShellRoute, Spinner } from "@/lib/protected-route";
import { AppShell } from "@/components/layout/AppShell";
import { TourHost } from "@/components/motion/Tour";
import { flagOn } from "@/lib/flags";
import TripPage from "@/pages/trips/TripPage";
import PhotoMapPage from "@/pages/trips/PhotoMapPage";
import GuessPage from "@/pages/play/GuessPage";
import { TabBar } from "@/components/shell/TabBar";
import { NAV } from "@/components/layout/nav-items";
import { isAppRoute, isPublicAppRoute } from "@/lib/app-routes";
import { useEffect, useRef, useState } from "react";
import { CinemaBackground } from "@/components/visual/CinemaBackground";
import { ColorParticles3D } from "@/components/visual/ColorParticles3D";
import DarkroomHome from "@/pages/user/DarkroomHome";
import Onboarding from "@/pages/onboarding/Onboarding";
import { DarkroomLanding } from "@/pages/onboarding/DarkroomLanding";
import { FIRSTRUN_EVENT, onboarded, writeFirstRun } from "@/lib/firstrun";
import { isNativeApp } from "@/lib/native/platform";
import Convert from "@/pages/tools/Convert";
import Analyze from "@/pages/tools/Analyze";
import Optimize from "@/pages/tools/Optimize";
import Studio from "@/pages/studio/Studio";
import Lab from "@/pages/lab/Lab";
import Guides from "@/pages/info/Guides";
import Looks from "@/pages/looks/Looks";
import Compare from "@/pages/looks/Compare";
import LookPage from "@/pages/looks/LookPage";
import AuthPage from "@/pages/auth/AuthPage";
import ForgotPassword from "@/pages/auth/ForgotPassword";
import ResetPassword from "@/pages/auth/ResetPassword";
import Upgrade from "@/pages/user/Upgrade";
import LibraryHub from "@/pages/user/LibraryHub";
import MeHub from "@/pages/user/MeHub";
import CommunityPage from "@/pages/community/CommunityPage";
import { RollsHome, RollJoin, RollScreen } from "@/pages/rolls/SharedRolls";
import { TemplatesList, TemplateUse } from "@/pages/templates/Templates";
import ProfilePage from "@/pages/community/ProfilePage";
import PostPage from "@/pages/community/PostPage";
import EditProfile from "@/pages/community/EditProfile";
import Guidelines from "@/pages/community/Guidelines";
import { hideWebPurchases } from "@/lib/native/platform";
import { Link as WLink } from "wouter";

/** /upgrade and /purchase/success in the iPhone app: no web purchases there (App Store 3.1.1). */
function NotInApp() {
  return (
    <div className="max-w-xl space-y-3" data-testid="not-in-app">
      <h2 className="k-title">Nothing to buy here</h2>
      <p className="text-muted-foreground">The iPhone app doesn't sell plans or packs. Anything already on your Kinora account is here when you sign in.</p>
      <p><WLink href="/downloads" className="k-btn-line">Your downloads</WLink></p>
    </div>
  );
}
import LearnMore from "@/pages/info/LearnMore";
import AccountSettings from "@/pages/user/AccountSettings";
import Admin from "@/pages/user/Admin";
import Downloads from "@/pages/user/Downloads";
import PurchaseSuccess from "@/pages/user/PurchaseSuccess";
import Beta from "@/pages/user/Beta";
import Resources from "@/pages/info/Resources";
import InstallLuts from "@/pages/info/InstallLuts";
import LutFormats from "@/pages/info/LutFormats";
import Privacy from "@/pages/legal/Privacy";
import Terms from "@/pages/legal/Terms";
import Refunds from "@/pages/legal/Refunds";
import About from "@/pages/info/About";
import Landing from "@/pages/info/Landing";
import Technical from "@/pages/info/Technical";
import Help from "@/pages/info/Help";
import { installNavHistory } from "@/lib/nav-history";
import { captureAttribution } from "@/lib/attribution";
import { PostExportPlans } from "@/components/onboarding/PostExportPlans";
import { ExportNudge } from "@/components/onboarding/ExportNudge";

installNavHistory();
// Where this visit came from (UTM, ref=, referring site), for /admin Channels; see lib/attribution.
captureAttribution();
import NotFound from "@/pages/not-found";

function Router() {
  const [location] = useLocation();
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const done = useOnboarded();
  const showTabs = (!!user && isAppRoute(location)) || isPublicAppRoute(location) || (location === "/" && done);
  // The iPhone app opens on onboarding the first time
  useEffect(() => { if (isNativeApp() && !done && location === "/") navigate("/start", { replace: true }); }, [done, location]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lets CSS pad page content above the phone tab bar only while it is shown.
  useEffect(() => {
    if (showTabs) document.body.dataset.bottomTabs = "1";
    else delete document.body.dataset.bottomTabs;
  }, [showTabs]);

  return (
    <>
      <NavBar />
      <Switch>
        <Route path="/" component={HomeRoute} />
        <Route path="/start" component={Onboarding} />
        <Route path="/lab" component={LabRoute} />
        {/* Shareable names for the four places; the app keeps /lab and /studio as canonical paths */}
        <Route path="/develop">
          {() => <Redirect to={"/lab" + window.location.search} replace />}
        </Route>
        <Route path="/shoot">
          <Redirect to="/lab?camera=1" replace />
        </Route>
        {/* A shared recipe code: /r/<code> opens Develop with the look on your latest photo */}
        <Route path="/r/:code">
          {(params: { code: string }) => <Redirect to={`/lab?rc=${encodeURIComponent(params.code)}`} replace />}
        </Route>
        <Route path="/look-lab">
          {() => <Redirect to={"/studio" + window.location.search} replace />}
        </Route>
        <Route path="/visuals">
          {() => {
            window.location.href = '/';
            return null;
          }}
        </Route>
        {/* Authenticated app sections share one persistent shell */}
        <AppRoute
          path="/studio"
          component={Studio}
          title="Look Lab"
          description="Match a look from references, try it on your photos, export it"
          flush
        />
        {/* Dashboard merged into Home; keep the query (e.g. ?upgrade=success). */}
        <Route path="/dashboard">
          {() => <Redirect to={"/" + window.location.search} replace />}
        </Route>
        <AppRoute
          path="/settings"
          component={AccountSettings}
          title="Settings"
          description="Account, profile and preferences"
        />
        <AppRoute
          path="/admin"
          component={Admin}
          title="Admin"
          description="Growth, the beta waitlist, invites and feedback"
        />
        <AppRoute
          path="/downloads"
          component={Downloads}
          title="Your downloads"
          description="LUT packs you own or get with Pro"
        />
        <AppRoute
          path="/purchase/success"
          component={hideWebPurchases() ? NotInApp : PurchaseSuccess}
          title="Thank you"
          description="Your purchase"
        />
        <AppRoute
          path="/convert"
          component={Convert}
          title={NAV.convert.label}
          description="Change a LUT's file format"
        />
        <AppRoute
          path="/analyze"
          component={Analyze}
          title={NAV.check.label}
          description={NAV.check.hint}
        />
        <AppRoute
          path="/optimize"
          component={Optimize}
          title={NAV.repair.label}
          description={NAV.repair.hint}
        />
        <ShellRoute path="/guides" component={Guides} title={NAV.guides.label} description={NAV.guides.hint} />
        {/* Editor guides and Learn are now the two tabs of Guides */}
        <Route path="/workflows">
          <Redirect to="/guides" replace />
        </Route>
        <Route path="/learn">
          <Redirect to="/guides?tab=learn" replace />
        </Route>
        <Route path="/library">
          {() => <AppShell title="Library" description="Your photos, rolls, trips and exports"><LibraryHub /></AppShell>}
        </Route>
        <Route path="/rolls/join/:code">
          {(params: { code: string }) => <RollJoin code={params.code} />}
        </Route>
        <Route path="/rolls/:id">
          {(params: { id: string }) => <RollScreen id={params.id} />}
        </Route>
        <Route path="/rolls" component={RollsHome} />
        <Route path="/community">
          {() => <AppShell title="Community" description="What people are developing"><CommunityPage /></AppShell>}
        </Route>
        <Route path="/community/guidelines">
          {() => <AppShell title="Community guidelines" description="What's welcome, and what isn't"><Guidelines /></AppShell>}
        </Route>
        <Route path="/p/:id">
          {(params: { id: string }) => <AppShell title="Post" description="From the Darkroom"><PostPage id={decodeURIComponent(params.id)} /></AppShell>}
        </Route>
        <Route path="/u/:handle">
          {(params: { handle: string }) => <AppShell title={`@${params.handle}`} description="Kinora profile"><ProfilePage handle={decodeURIComponent(params.handle)} /></AppShell>}
        </Route>
        <Route path="/me/profile">
          {() => <AppShell title="Your profile" description="Public profile and private details"><EditProfile /></AppShell>}
        </Route>
        <Route path="/me">
          {() => <AppShell title="Me" description="Plan, settings, help"><MeHub /></AppShell>}
        </Route>
        <Route path="/trip/:id">
          {(params: { id: string }) => (flagOn("trips") ? <TripPage tripId={decodeURIComponent(params.id)} /> : <Redirect to="/library" replace />)}
        </Route>
        <Route path="/map">
          {() => (flagOn("trips") ? <PhotoMapPage /> : <Redirect to="/library" replace />)}
        </Route>
        <Route path="/play">
          {() => (flagOn("guess") ? <GuessPage /> : <Redirect to="/" replace />)}
        </Route>
        <Route path="/look/:key">
          {(params: { key: string }) => <LookPage lookKey={decodeURIComponent(params.key)} />}
        </Route>
        <Route path="/looks" component={LooksRoute} />
        <Route path="/templates" component={TemplatesRoute} />
        <Route path="/templates/:id">
          {(params: { id: string }) => <AppShell title="Templates" description="Finished posts with your photos"><TemplateUse id={decodeURIComponent(params.id)} /></AppShell>}
        </Route>
        <Route path="/looks/compare" component={CompareRoute} />
        {/* Legacy routes -> Studio (client-side, so auth state is preserved) */}
        <Route path="/generate">
          <Redirect to="/studio" />
        </Route>
        <Route path="/tools">
          <Redirect to="/studio" />
        </Route>
        {/* The public front page, also reachable when signed in (Home is then the desk) */}
        <Route path="/welcome" component={Landing} />
        <Route path="/technical" component={Technical} />
        <Route path="/color-science" component={LearnMore} />
        <Route path="/resources" component={Resources} />
        <Route path="/resources/install-luts" component={InstallLuts} />
        <Route path="/resources/lut-formats" component={LutFormats} />
        {/* "Create from images" was the old name for building a look from references: that is Look Lab */}
        <Route path="/resources/create-from-images">
          <Redirect to="/studio" replace />
        </Route>
        <Route path="/beta" component={Beta} />
        <Route path="/privacy" component={Privacy} />
        <Route path="/terms" component={Terms} />
        <Route path="/refunds" component={Refunds} />
        <Route path="/about" component={About} />
        <Route path="/help" component={Help} />
        {/* The old Support page became the help centre */}
        <Route path="/support">
          <Redirect to="/help#contact" />
        </Route>
        {/* Plans is a full-screen L4 page with its own close button, signed in or not */}
        <Route path="/upgrade" component={Upgrade} />
        <Route path="/auth" component={AuthPage} />
        <Route path="/forgot-password" component={ForgotPassword} />
        <Route path="/reset-password" component={ResetPassword} />
        <Route component={NotFound} />
      </Switch>
      {showTabs && <TabBar />}
      <TourHost />
      {/* Activation: "now export it" after the first look, then a gentle Plans sheet after an export */}
      <ExportNudge />
      <PostExportPlans />
    </>
  );
}

/**
 * Develop (/lab). Signed in, its gallery and My looks sit inside the app shell;
 * signed out it stands alone. Either way the editor and camera go full-screen.
 */
/** Re-renders when onboarding finishes (in this tab or another). */
function useOnboarded() {
  const [done, setDone] = useState(onboarded);
  useEffect(() => {
    const on = () => setDone(onboarded());
    window.addEventListener(FIRSTRUN_EVENT, on); window.addEventListener("storage", on);
    return () => { window.removeEventListener(FIRSTRUN_EVENT, on); window.removeEventListener("storage", on); };
  }, []);
  return done;
}

/**
 * Home (/): signed in or onboarded, the Darkroom Home in the app shell; otherwise
 * the Darkroom landing, the same design on phones and desktops. The long-form
 * page stays at /welcome.
 */
function HomeRoute() {
  const { user, isLoading } = useAuth();
  const [, navigate] = useLocation();
  const done = useOnboarded();
  if (!done && isLoading) return <Spinner />;
  if (user || done) return <AppShell title="Home" description="Your photos, looks and LUTs"><DarkroomHome /></AppShell>;
  return <DarkroomLanding onStart={() => navigate("/start?s=stepper&step=1")} onOpenApp={() => writeFirstRun({ done: true })} />;
}

function LabRoute() {
  const { user, isLoading } = useAuth();
  // Decided once per visit: a late sign-in answer must not restart the editor mid-edit
  const shell = useRef<boolean | null>(null);
  if (shell.current === null && !isLoading) shell.current = !!user;
  if (shell.current === null) return <Spinner />;
  if (!shell.current) return <Lab />;
  return (
    <AppShell title={NAV.develop.label} description={NAV.develop.hint} flush>
      <Lab inShell />
    </AppShell>
  );
}

/** Looks (/looks): saved looks live on this device, so the page works signed in or out. */
function TemplatesRoute() {
  return (
    <AppShell title="Templates" description="Finished posts with your photos">
      <TemplatesList />
    </AppShell>
  );
}

function LooksRoute() {
  return (
    <AppShell title={NAV.looks.label} description={NAV.looks.hint}>
      <Looks />
    </AppShell>
  );
}

/** Compare (/looks/compare): looks side by side across many photos. */
function CompareRoute() {
  return (
    <AppShell title="Compare looks" description="Looks side by side on your photos">
      <Compare />
    </AppShell>
  );
}

/** iPhone app, signed in: pick up App Store renewals, refunds and purchases from other devices. */
function StoreSync() {
  const { user } = useAuth();
  useEffect(() => { if (user) startStoreSync(); }, [user]);
  return null;
}

/** Account looks: claim this device's shelf, push edits and pull other devices'. */
function LookSync() {
  const { user } = useAuth();
  useLookSync(user?.id ?? null);
  return null;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <TooltipProvider>
            <div className="min-h-screen bg-background relative">
              <div className="relative z-10">
                <Toaster />
                <StoreSync />
                <LookSync />
                <Router />
              </div>
            </div>
          </TooltipProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
