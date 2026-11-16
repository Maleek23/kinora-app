import { Link } from "wouter";
import { LegalDraftNotice } from "@/components/legal/LegalDraftNotice";
import { LegalSection } from "@/components/legal/LegalSection";
import { TIER_CONFIG, formatUsd } from "@shared/tiers";

const plus = TIER_CONFIG.plus;
const pro = TIER_CONFIG.pro;

export default function Terms() {
  return (
    <div className="container mx-auto max-w-3xl px-4 py-12">
      <div className="k-page-head">
        <p className="k-eyebrow">Kinora · legal</p>
        <h1 className="k-title">Terms of service</h1>
        <p className="k-lede">Draft of 8 November 2026. The rules for using Kinora, buying a plan or a pack, and what you may do with what you make.</p>
      </div>
      <LegalDraftNotice />
      <div className="mt-6 space-y-6">
        <LegalSection title="1. Who we are">
          <p>Kinora is operated by [legal entity name], [address]. By creating an account, buying a plan or pack, or using Kinora, you agree to these terms, the <Link href="/privacy">privacy policy</Link> and the <Link href="/refunds">refund policy</Link>.</p>
        </LegalSection>
        <LegalSection title="2. What Kinora does">
          <p>Kinora develops photos and video through a modelled film negative and print, and exports looks as LUTs for editing apps. Most processing runs in your browser or on your device. Looks are modelled from published data and our own tests. They are not products of any film manufacturer, and stock names appear only as factual reference.</p>
        </LegalSection>
        <LegalSection title="3. Accounts">
          <ul>
            <li>You must be at least 13 (16 in the EEA and UK). If you are under 18, a parent or guardian must agree to these terms.</li>
            <li>Keep your password secret. You are responsible for activity on your account. One person per account.</li>
          </ul>
        </LegalSection>
        <LegalSection id="plans" title="4. Plans, packs and payment">
          <ul>
            <li><strong>Free</strong> costs nothing and may change.</li>
            <li><strong>Plus</strong> ({formatUsd(plus.priceMonthly)}/month or {formatUsd(plus.priceYearly)}/year) and <strong>Pro</strong> ({formatUsd(pro.priceMonthly)}/month or {formatUsd(pro.priceYearly)}/year) are subscriptions in US dollars. They renew automatically until you cancel. Prices in other currencies are shown at checkout.</li>
            <li><strong>Packs</strong> and the <strong>Founder lifetime</strong> offer are one-time purchases. "Lifetime" means for the life of the Kinora product. If Kinora shuts down, we will give at least 90 days' notice and let you download your packs and saved LUTs.</li>
            <li>Web payments are processed by Stripe. Purchases in the iPhone app are processed by Apple, and Apple's terms govern their billing, renewals and refunds.</li>
            <li>Taxes such as VAT, GST or sales tax are added where required.</li>
            <li><strong>Price changes:</strong> we email you at least 30 days before a new price applies to your subscription, and it starts at your next renewal. Founder-priced subscriptions keep their price while they stay active.</li>
            <li><strong>Cancelling:</strong> cancel any time in Account settings (web) or in your Apple ID settings (app). You keep access until the end of the period you paid for.</li>
          </ul>
        </LegalSection>
        <LegalSection id="referrals" title="4a. Referrals (draft)">
          <p>When the referral program is running, you can share your personal link. If someone new signs up with it and then pays for their first month or year of a plan, you each get one free month:</p>
          <ul>
            <li>The month is a credit on your Kinora bill worth one month of your current plan, or, if you don't pay for a plan, a month of Plus. Your friend's credit applies to their next bill.</li>
            <li>Nothing is given for sign-ups alone, for LUT packs or for the Founder lifetime deal. You can earn at most 12 months in any 12-month period.</li>
            <li>Referring yourself (another account, email address or device of yours), buying through fake or shared accounts, or spamming your link isn't allowed; we may withhold or remove rewards gained that way.</li>
            <li>Credits have no cash value, can't be transferred, and end if the account is deleted. If that first payment is refunded, we may remove both rewards.</li>
            <li>We may change or end the program with 30 days' notice; rewards already earned are kept.</li>
          </ul>
        </LegalSection>
        <LegalSection title="5. Trials">
          <p>Some yearly plans may start with a free trial. We show the length and the charge date before you start, and email you before the trial ends. Cancel before then and you will not be charged.</p>
        </LegalSection>
        <LegalSection title="6. Your content">
          <ul>
            <li>You keep all rights to the photos, video and references you use in Kinora.</li>
            <li>Photos and video you develop are processed on your device. We store only what you choose to save to your account, such as LUTs, and use it only to run Kinora for you.</li>
            <li>You must have the rights to anything you upload, including Look Lab references.</li>
          </ul>
        </LegalSection>
        <LegalSection title="7. What you may do with exports">
          <p>Images, video and LUTs you export are yours to use in personal and commercial work, on every plan. You may not resell or share Kinora looks or LUT packs as a pack or library, or use them to build a competing product.</p>
        </LegalSection>
        <LegalSection id="licence" title="7a. Licence for LUT packs">
          <p>When you buy a LUT pack (or get one with Pro), we give you a personal, non-exclusive, non-transferable licence to use its files:</p>
          <ul>
            <li><strong>You may</strong> use the LUTs in your own personal and commercial work: client projects, films, photos and social posts, with no credit needed. You may install them on all the computers and devices you use.</li>
            <li><strong>You may not</strong> resell, share, give away or redistribute the pack or any of its files, on their own or inside another product (another LUT pack, preset, template or app), or put them where others can download them.</li>
          </ul>
          <p>Work you make with the LUTs is yours. The files stay ours. If you break this licence, it ends.</p>
        </LegalSection>
        <LegalSection title="8. Acceptable use">
          <p>Do not use Kinora to break the law, get around plan limits or payment, scrape or overload the service, or harass other people in our community spaces. Do not reverse-engineer Kinora except where the law allows it.</p>
        </LegalSection>
        <LegalSection title="9. Copyright complaints">
          <p>If you believe something on Kinora infringes your copyright, send a notice to [copyright agent and address] with what is infringed, where it is, your contact details and a good-faith statement. We may suspend accounts that repeatedly infringe.</p>
        </LegalSection>
        <LegalSection title="10. Changes and availability">
          <p>We may change or stop features. We will tell you about material changes to these terms at least 30 days before they take effect. We aim for high availability but cannot promise the service will never be interrupted.</p>
        </LegalSection>
        <LegalSection title="11. Disclaimers and liability">
          <p>Kinora is provided "as is". As far as the law allows, we are not liable for indirect or consequential losses, and our total liability is limited to what you paid us in the 12 months before a claim. Nothing here limits consumer rights that cannot be waived.</p>
        </LegalSection>
        <LegalSection title="12. Ending your account">
          <p>You can delete your account at any time in Account settings. We may suspend or close accounts that break these terms. If we close a paid account without cause, we refund the unused part of the period.</p>
        </LegalSection>
        <LegalSection title="13. Law and disputes">
          <p>These terms are governed by the laws of [state or country]. [Venue and dispute process to be confirmed by counsel.]</p>
        </LegalSection>
      </div>
    </div>
  );
}
