import { useAuth } from "@/hooks/use-auth";
import Landing from "@/pages/info/Landing";
import HomeDesk from "@/pages/user/HomeDesk";

export default function Home() {
  const { user } = useAuth();

  // Guests get the public front page. Signed-in users get the instrument's
  // own front door, inside the app shell — not the dashboard without chrome.
  return user ? <HomeDesk /> : <Landing />;
}
