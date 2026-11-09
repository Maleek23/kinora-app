import { LegalDraftNotice } from "@/components/legal/LegalDraftNotice";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Footer } from "@/components/layout/Footer";
import { useSupportEmail } from "@/hooks/use-support-email";

export default function Privacy() {
  const supportEmail = useSupportEmail();
  return (
      <div className="container mx-auto px-4 py-12 max-w-4xl">
        <div className="mb-8">
          <p className="k-eyebrow">Kinora · legal</p>
          <h1 className="k-title mt-3">Privacy policy</h1>
          <p className="k-lede">
            Last updated: 8 November 2026. Photos and video you open in Develop stay on your device; they are
            never uploaded to Kinora's servers unless you use a feature that says so (Look Lab references).
          </p>
        </div>

        <div className="mb-6"><LegalDraftNotice /></div>
        <div className="space-y-8">
          <Card className="bg-card">
            <CardHeader>
              <CardTitle>1. Information we collect</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div>
                <h3 className="font-semibold mb-2">Account information</h3>
                <p className="text-muted-foreground">
                  When you create an account, we collect your email address and password (the password is stored salted and hashed with scrypt, never in plain text).
                </p>
              </div>
              
              <div>
                <h3 className="font-semibold mb-2">Usage data</h3>
                <p className="text-muted-foreground">
                  We count the looks and LUTs you build each month to apply plan limits. We do not keep the photos you develop or the content of the LUTs you export.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-2">Payment information</h3>
                <p className="text-muted-foreground">
                  Payment processing is handled securely by Stripe. We never store your credit card information on our servers.
                  Stripe collects billing information according to their{' '}
                  <a href="https://stripe.com/privacy" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    Privacy Policy
                  </a>.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-card">
            <CardHeader>
              <CardTitle>2. How we use your information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <ul className="list-disc pl-6 space-y-2 text-muted-foreground">
                <li>Provide and maintain Kinora</li>
                <li>Build looks from your Look Lab references and deliver LUTs you ask us to email</li>
                <li>Manage your account and subscription tier</li>
                <li>Enforce usage limits and billing</li>
                <li>Send service-related emails (LUT delivery, account notifications)</li>
                <li>Improve Kinora, using the anonymous product counts described in section 5</li>
              </ul>
              
              <p className="text-muted-foreground mt-4">
                <strong>We do NOT:</strong> Sell your data, use your uploaded images for marketing, or share your information with third parties except as required for service operation (Stripe for payments, Resend for email delivery).
              </p>
            </CardContent>
          </Card>

          <Card className="bg-card">
            <CardHeader>
              <CardTitle>3. Data storage and security</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div>
                <h3 className="font-semibold mb-2">Security measures</h3>
                <ul className="list-disc pl-6 space-y-2 text-muted-foreground">
                  <li>Passwords are hashed using bcrypt before storage</li>
                  <li>All connections use HTTPS/TLS encryption</li>
                  <li>Database hosted securely with Neon (PostgreSQL)</li>
                  <li>Session management with secure, HTTP-only cookies</li>
                  <li>CSRF protection on all forms</li>
                  <li>Rate limiting to prevent abuse</li>
                </ul>
              </div>

              <div>
                <h3 className="font-semibold mb-2 mt-4">Data retention</h3>
                <p className="text-muted-foreground">
                  Uploaded images are processed in-memory and deleted immediately after LUT generation.
                  We store only the generated LUTs you choose to save (up to your tier limit). Account data
                  is retained until you delete your account.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-card">
            <CardHeader>
              <CardTitle>4. Your rights</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="text-muted-foreground">You have the right to:</p>
              <ul className="list-disc pl-6 space-y-2 text-muted-foreground">
                <li>Access your personal data</li>
                <li>Correct inaccurate data</li>
                <li>Delete your account and all associated data</li>
                <li>Export your saved LUTs</li>
                <li>Opt out of marketing emails (service emails are required)</li>
              </ul>
              <p className="text-muted-foreground mt-4">
                To exercise these rights, contact us at{' '}
                <a href={`mailto:${supportEmail}`} className="text-primary hover:underline">{supportEmail}</a>
              </p>
            </CardContent>
          </Card>

          <Card className="bg-card">
            <CardHeader>
              <CardTitle>5. Cookies, analytics and the iPhone beta list</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p>
                We use one essential cookie to keep you logged in. We do not use advertising cookies or
                any third-party analytics or tracking scripts.
              </p>
              <h3 id="analytics" className="pt-2 font-medium text-foreground">Anonymous product counts</h3>
              <p>
                To see whether Kinora works for people, the site counts a handful of moments: the landing page
                being viewed, "Develop a photo" being clicked, a first look applied, a first export, a LUT pack
                download and a beta sign-up. Each count is sent to Kinora's own server with a random ID that
                your browser makes up and keeps in local storage. It is not linked to your account, email,
                IP address or photos. If your browser sends Do Not Track or Global Privacy Control, nothing
                is counted at all. Clearing your site data resets the ID.
              </p>
              <p>
                Sometimes we test two versions of a page, such as two headlines. The same random ID picks which
                version you see, and we count which version was shown and whether it was followed by a click
                or checkout. With Do Not Track or Global Privacy Control you always see the usual version and
                nothing is counted.
              </p>
              <h3 id="waitlist" className="pt-2 font-medium text-foreground">iPhone beta waitlist</h3>
              <p>
                If you join the iPhone beta list, we keep your email, what you shoot on and the handle you
                chose to give (optional). We use them only to invite you to the TestFlight beta and to tell
                you when the app launches. We never sell or share the list. Ask us to remove you at any time
                at the address below and we will delete your entry.
              </p>
            </CardContent>
          </Card>

          <Card className="bg-card">
            <CardHeader>
              <CardTitle>6. Third-party services</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div>
                <h3 className="font-semibold mb-2">Stripe (payments)</h3>
                <p className="text-muted-foreground">
                  Handles all payment transactions. Subject to{' '}
                  <a href="https://stripe.com/privacy" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    Stripe's Privacy Policy
                  </a>.
                </p>
              </div>
              
              <div>
                <h3 className="font-semibold mb-2">Resend (email delivery)</h3>
                <p className="text-muted-foreground">
                  Delivers account emails and LUT files you ask us to email. Subject to{' '}
                  <a href="https://resend.com/legal/privacy-policy" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    Resend's Privacy Policy
                  </a>.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-2">Neon (database hosting)</h3>
                <p className="text-muted-foreground">
                  PostgreSQL database hosting. Subject to{' '}
                  <a href="https://neon.tech/privacy-policy" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    Neon's Privacy Policy
                  </a>.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-card">
            <CardHeader>
              <CardTitle>7. Children's privacy</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              <p>
                Kinora is not intended for users under 13 years of age. We do not knowingly collect
                personal information from children under 13.
              </p>
            </CardContent>
          </Card>

          <Card className="bg-card">
            <CardHeader>
              <CardTitle>8. Changes to this policy</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              <p>
                We may update this Privacy Policy from time to time. We will notify you of any changes
                by posting the new Privacy Policy on this page and updating the "Last updated" date.
              </p>
            </CardContent>
          </Card>

          <Card className="bg-card">
            <CardHeader>
              <CardTitle>9. Contact us</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              <p>
                If you have questions about this Privacy Policy, please contact us:
              </p>
              <ul className="mt-4 space-y-2">
                <li>
                  <strong>Email:</strong>{' '}
                  <a href={`mailto:${supportEmail}`} className="text-primary hover:underline">{supportEmail}</a>
                </li>
                {/* TODO(legal): name the legal entity once confirmed */}
                <li><strong>Company:</strong> Kinora (legal entity to be confirmed)</li>
              </ul>
            </CardContent>
          </Card>
        </div>
        
        <Footer />
      </div>
  );
}
