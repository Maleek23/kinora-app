// Reference: blueprint:javascript_auth_all_persistance
import { Switch, Route, Redirect, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/layout/ThemeProvider";
import { AuthProvider } from "@/hooks/use-auth";
import { NavBar } from "@/components/layout/NavBar";
import { AppRoute } from "@/lib/protected-route";
import { CinemaBackground } from "@/components/visual/CinemaBackground";
import { ColorParticles3D } from "@/components/visual/ColorParticles3D";
import Home from "@/pages/Home";
import Convert from "@/pages/tools/Convert";
import Analyze from "@/pages/tools/Analyze";
import Optimize from "@/pages/tools/Optimize";
import Workflows from "@/pages/tools/Workflows";
import Studio from "@/pages/studio/Studio";
import Lab from "@/pages/lab/Lab";
import Learn from "@/pages/info/Learn";
import AuthPage from "@/pages/auth/AuthPage";
import ForgotPassword from "@/pages/auth/ForgotPassword";
import ResetPassword from "@/pages/auth/ResetPassword";
import Upgrade from "@/pages/user/Upgrade";
import LearnMore from "@/pages/info/LearnMore";
import AccountSettings from "@/pages/user/AccountSettings";
import Dashboard from "@/pages/user/Dashboard";
import Resources from "@/pages/info/Resources";
import InstallLuts from "@/pages/info/InstallLuts";
import LutFormats from "@/pages/info/LutFormats";
import CreateFromImages from "@/pages/info/CreateFromImages";
import Privacy from "@/pages/legal/Privacy";
import Terms from "@/pages/legal/Terms";
import About from "@/pages/info/About";
import Support from "@/pages/info/Support";
import NotFound from "@/pages/not-found";

function Router() {
  const [location] = useLocation();
  return (
    <>
      {!location.startsWith("/lab") && <NavBar />}
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/lab" component={Lab} />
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
          title="Studio"
          description="Source → analyze → refine → preview → export"
          bare
        />
        <AppRoute
          path="/dashboard"
          component={Dashboard}
          title="Dashboard"
          description="Usage, saved LUTs and quick actions"
        />
        <AppRoute
          path="/settings"
          component={AccountSettings}
          title="Settings"
          description="Account, profile and preferences"
        />
        <AppRoute
          path="/convert"
          component={Convert}
          title="Convert"
          description="Reformat an existing LUT file"
        />
        <AppRoute
          path="/analyze"
          component={Analyze}
          title="Analyze"
          description="Scan a LUT for banding and quality issues"
        />
        <AppRoute
          path="/optimize"
          component={Optimize}
          title="Optimize"
          description="Remove invalid points and smooth gradients"
        />
        <Route path="/workflows" component={Workflows} />
        <Route path="/learn" component={Learn} />
        {/* Legacy routes -> Studio (client-side, so auth state is preserved) */}
        <Route path="/generate">
          <Redirect to="/studio" />
        </Route>
        <Route path="/tools">
          <Redirect to="/studio" />
        </Route>
        <Route path="/color-science" component={LearnMore} />
        <Route path="/resources" component={Resources} />
        <Route path="/resources/install-luts" component={InstallLuts} />
        <Route path="/resources/lut-formats" component={LutFormats} />
        <Route path="/resources/create-from-images" component={CreateFromImages} />
        <Route path="/privacy" component={Privacy} />
        <Route path="/terms" component={Terms} />
        <Route path="/about" component={About} />
        <Route path="/support" component={Support} />
        <Route path="/upgrade" component={Upgrade} />
        <Route path="/auth" component={AuthPage} />
        <Route path="/forgot-password" component={ForgotPassword} />
        <Route path="/reset-password" component={ResetPassword} />
        <Route component={NotFound} />
      </Switch>
    </>
  );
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
