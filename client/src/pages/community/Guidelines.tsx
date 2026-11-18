import { Link } from "wouter";

/** Community guidelines (/community/guidelines). Agreed to before the first post (App Store 1.2). */
export default function Guidelines() {
  return (
    <div className="cm cm-doc" data-testid="community-guidelines">
      <p className="dk-eyebrow-c">Community</p>
      <h1 className="dk-serif cm-h1">Community guidelines</h1>
      <p>Kinora's community is for photographs and the looks behind them. Post your own work, credit others, and be kind.</p>
      <h2>Post</h2>
      <ul>
        <li>Only photos you took or have the right to share.</li>
        <li>Ask before posting a recognisable person who isn't you, and never post someone in a private moment.</li>
        <li>Captions about the photo, the look and how you made it. No spam, ads or links to buy things.</li>
      </ul>
      <h2>Not allowed (zero tolerance)</h2>
      <ul>
        <li>Nudity or sexual content, and anything sexualising minors.</li>
        <li>Violence, gore, self-harm, or anything that threatens or harasses a person or group.</li>
        <li>Hate based on race, ethnicity, religion, gender, sexuality, disability or nationality.</li>
        <li>Someone else's work passed off as yours, or private information (addresses, phone numbers).</li>
      </ul>
      <h2>What happens</h2>
      <ul>
        <li>Anyone can report a post. A post reported by several people is hidden until Kinora reviews it, usually within 24 hours.</li>
        <li>Kinora removes posts that break these rules and bans accounts that do it on purpose or again.</li>
        <li>You can block anyone: you stop seeing their posts and profile.</li>
        <li>You can delete your posts at any time; deleting your account deletes them all.</li>
      </ul>
      <h2>Privacy</h2>
      <p>Only the photo you choose to post is uploaded. Kinora removes its location and camera details before anyone sees it. Your email and phone are never shown.</p>
      <p className="dk-fine">Questions or something urgent: <Link href="/help" className="underline">contact Kinora</Link>.</p>
    </div>
  );
}
