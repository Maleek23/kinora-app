import { useState, useEffect } from "react";
import { getTierDisplayName, normalizeTier } from "@shared/tiers";
import { useAuth } from "@/hooks/use-auth";
import { Link, useLocation } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useMutation } from "@tanstack/react-query";
import { Footer } from "@/components/layout/Footer";
import { ManageBilling } from "@/components/shared/ManageBilling";
import { DeleteAccount } from "@/components/account/DeleteAccount";
import { ReferralCard } from "@/components/account/ReferralCard";
import { useSupportEmail } from "@/hooks/use-support-email";
import { A11ySwitches, ModeSeg, SkinPicks, SoundSeg } from "@/components/layout/Appearance";
import {
  User,
  Mail,
  Lock,
  Briefcase,
  Building2,
  Globe,
  Twitter,
  Instagram,
  Linkedin,
  Crown,
  Zap,
  Save,
  Loader2
} from "lucide-react";
export default function AccountSettings() {
  const supportEmail = useSupportEmail();
  const { user, logoutMutation } = useAuth();
  const [, navigate] = useLocation();
  const { toast } = useToast();

  // Profile form state
  const [profileData, setProfileData] = useState({
    username: user?.username || "",
    occupation: user?.occupation || "",
    company: user?.company || "",
    yearsExperience: user?.yearsExperience || "",
    bio: user?.bio || "",
    website: user?.website || "",
    twitter: user?.twitter || "",
    instagram: user?.instagram || "",
    linkedin: user?.linkedin || "",
  });

  // Password change form
  const [passwordData, setPasswordData] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  // Auth guard
  useEffect(() => {
    if (!user) {
      navigate("/auth");
    }
  }, [user, navigate]);

  // Update profile mutation
  const updateProfileMutation = useMutation({
    mutationFn: async (data: typeof profileData) => {
      return await apiRequest("PATCH", "/api/user/profile", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/user"] });
      toast({
        title: "Profile updated",
        description: "Your profile has been saved successfully.",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: error.message || "Could not update profile",
      });
    },
  });

  // Update password mutation
  const updatePasswordMutation = useMutation({
    mutationFn: async (data: typeof passwordData) => {
      return await apiRequest("PATCH", "/api/user/password", data);
    },
    onSuccess: () => {
      setPasswordData({ currentPassword: "", newPassword: "", confirmPassword: "" });
      toast({
        title: "Password updated",
        description: "Your password has been changed successfully.",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Password update failed",
        description: error.message || "Could not update password",
      });
    },
  });

  if (!user) {
    return null;
  }

  const isPro = user.tier === "pro";

  const handleProfileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateProfileMutation.mutate(profileData);
  };

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      toast({
        variant: "destructive",
        title: "Passwords don't match",
        description: "Please make sure both passwords are the same.",
      });
      return;
    }

    if (passwordData.newPassword.length < 6) {
      toast({
        variant: "destructive",
        title: "Password too short",
        description: "Password must be at least 6 characters.",
      });
      return;
    }

    updatePasswordMutation.mutate(passwordData);
  };

  return (
    <div>
      <div className="max-w-4xl">
        {/* Header removed: AppShell already renders the title "Settings" and its
            description, and it also renders the tier badge. This page repeated
            both, directly beneath them. The wrapper also used to be
            min-h-screen + container p-6, which stacked a second full page
            padding inside the shell's own. */}
        <div className="space-y-6">
          {(user as { isAdmin?: boolean } | null)?.isAdmin && (
            <Link href="/admin" className="k-btn-line" data-testid="settings-admin">Admin: growth numbers and the beta list</Link>
          )}
          {/* Appearance: skin, mode and accessibility, saved on this device */}
          <section id="appearance" className="sk-settings dk-glass" aria-labelledby="settings-appearance">
            <div>
              <h2 id="settings-appearance" className="dk-serif sk-settings-h">Appearance</h2>
              <p className="dk-fine">Saved on this device. Photos always show in their own colours.</p>
            </div>
            <SkinPicks />
            <ModeSeg />
            <div className="sk-settings-acc">
              <p className="dk-eyebrow-c">Accessibility</p>
              <A11ySwitches />
              <SoundSeg />
            </div>
          </section>

          {/* Account Information */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Account
              </CardTitle>
              <CardDescription>Your email and subscription tier</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="text-sm font-medium">Email</Label>
                <div className="flex items-center gap-2 mt-2 p-3 bg-muted rounded-lg">
                  <Mail className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm" data-testid="text-email">{user.email}</span>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Email cannot be changed. Contact support if needed.
                </p>
              </div>

              <div>
                <Label className="text-sm font-medium">Current plan</Label>
                <div className="flex items-center justify-between mt-2 p-3 bg-muted rounded-lg">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold" data-testid="text-current-plan">{getTierDisplayName(normalizeTier(user.tier))}{(user as { lifetimePro?: boolean }).lifetimePro ? " · Founder lifetime" : ""}</span>
                  </div>
                  {!isPro && (
                    <Button size="sm" variant="outline" onClick={() => navigate("/upgrade")} data-testid="button-upgrade" data-web-purchase>
                      Upgrade
                    </Button>
                  )}
                </div>
                {(user as { lifetimePro?: boolean }).lifetimePro && (
                  <p className="text-xs text-muted-foreground mt-1" data-testid="text-lifetime">Pro for the life of Kinora, paid once. Nothing renews.</p>
                )}
                {normalizeTier(user.tier) !== "free" && (!(user as { lifetimePro?: boolean }).lifetimePro || !!user.stripeSubscriptionId) && (
                  <div className="mt-3" data-web-purchase>
                    <ManageBilling />
                    <p className="text-xs text-muted-foreground mt-1">Change plan, update your card, get invoices or cancel, on Stripe.</p>
                  </div>
                )}
              </div>

              <div>
                <Label className="text-sm font-medium">Your downloads</Label>
                <div className="flex items-center justify-between gap-3 mt-2 p-3 bg-muted rounded-lg">
                  <span className="text-sm text-muted-foreground">LUT packs you've bought, and the ones Pro includes.</span>
                  <Link href="/downloads" className="k-btn-line" data-testid="settings-downloads">Open</Link>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Professional Profile */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Profile
              </CardTitle>
              <CardDescription>Tell us about your work and experience</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleProfileSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="username">Display name</Label>
                  <Input
                    id="username"
                    value={profileData.username}
                    onChange={(e) => setProfileData({ ...profileData, username: e.target.value })}
                    placeholder="Your name"
                    data-testid="input-username"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="occupation">Occupation</Label>
                    <Select
                      value={profileData.occupation}
                      onValueChange={(value) => setProfileData({ ...profileData, occupation: value })}
                    >
                      <SelectTrigger data-testid="select-occupation" aria-label="Occupation">
                        <SelectValue placeholder="Select your role" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cinematographer">Cinematographer</SelectItem>
                        <SelectItem value="colorist">Colorist</SelectItem>
                        <SelectItem value="editor">Video editor</SelectItem>
                        <SelectItem value="director">Director</SelectItem>
                        <SelectItem value="photographer">Photographer</SelectItem>
                        <SelectItem value="content_creator">Content creator</SelectItem>
                        <SelectItem value="student">Student</SelectItem>
                        <SelectItem value="hobbyist">Hobbyist</SelectItem>
                        <SelectItem value="other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="company">Company or studio</Label>
                    <Input
                      id="company"
                      value={profileData.company}
                      onChange={(e) => setProfileData({ ...profileData, company: e.target.value })}
                      placeholder="Freelance"
                      data-testid="input-company"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="experience">Years of experience</Label>
                  <Select
                    value={profileData.yearsExperience}
                    onValueChange={(value) => setProfileData({ ...profileData, yearsExperience: value })}
                  >
                    <SelectTrigger data-testid="select-experience" aria-label="Years of experience">
                      <SelectValue placeholder="Select years of experience" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="beginner">Just starting</SelectItem>
                      <SelectItem value="1-2">1-2 years</SelectItem>
                      <SelectItem value="3-5">3-5 years</SelectItem>
                      <SelectItem value="6-10">6-10 years</SelectItem>
                      <SelectItem value="10+">10+ years</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="bio">Bio</Label>
                  <Textarea
                    id="bio"
                    value={profileData.bio}
                    onChange={(e) => setProfileData({ ...profileData, bio: e.target.value })}
                    placeholder="Tell us a bit about yourself..."
                    className="resize-none h-24"
                    data-testid="input-bio"
                  />
                </div>

                <Separator className="my-6" />

                <div>
                  <Label className="text-sm font-medium mb-3 block">Social and web</Label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="website" className="text-xs flex items-center gap-1">
                        <Globe className="w-3 h-3" /> Website
                      </Label>
                      <Input
                        id="website"
                        value={profileData.website}
                        onChange={(e) => setProfileData({ ...profileData, website: e.target.value })}
                        placeholder="https://yoursite.com"
                        data-testid="input-website"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="twitter" className="text-xs flex items-center gap-1">
                        <Twitter className="w-3 h-3" /> Twitter/X
                      </Label>
                      <Input
                        id="twitter"
                        value={profileData.twitter}
                        onChange={(e) => setProfileData({ ...profileData, twitter: e.target.value })}
                        placeholder="@username"
                        data-testid="input-twitter"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="instagram" className="text-xs flex items-center gap-1">
                        <Instagram className="w-3 h-3" /> Instagram
                      </Label>
                      <Input
                        id="instagram"
                        value={profileData.instagram}
                        onChange={(e) => setProfileData({ ...profileData, instagram: e.target.value })}
                        placeholder="@username"
                        data-testid="input-instagram"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="linkedin" className="text-xs flex items-center gap-1">
                        <Linkedin className="w-3 h-3" /> LinkedIn
                      </Label>
                      <Input
                        id="linkedin"
                        value={profileData.linkedin}
                        onChange={(e) => setProfileData({ ...profileData, linkedin: e.target.value })}
                        placeholder="linkedin.com/in/username"
                        data-testid="input-linkedin"
                      />
                    </div>
                  </div>
                </div>

                <Button 
                  type="submit" 
                  className="w-full bg-primary"
                  disabled={updateProfileMutation.isPending}
                  data-testid="button-save-profile"
                >
                  {updateProfileMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Saving…
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4 mr-2" />
                      Save profile
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Change password */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Change password
              </CardTitle>
              <CardDescription>Update your password to keep your account secure</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="current-password">Current password</Label>
                  <Input
                    id="current-password"
                    type="password"
                    value={passwordData.currentPassword}
                    onChange={(e) => setPasswordData({ ...passwordData, currentPassword: e.target.value })}
                    required
                    data-testid="input-current-password"
                    placeholder="••••••••"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="new-password">New password</Label>
                  <Input
                    id="new-password"
                    type="password"
                    value={passwordData.newPassword}
                    onChange={(e) => setPasswordData({ ...passwordData, newPassword: e.target.value })}
                    required
                    data-testid="input-new-password"
                    placeholder="••••••••"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="confirm-password">Confirm new password</Label>
                  <Input
                    id="confirm-password"
                    type="password"
                    value={passwordData.confirmPassword}
                    onChange={(e) => setPasswordData({ ...passwordData, confirmPassword: e.target.value })}
                    required
                    data-testid="input-confirm-password"
                    placeholder="••••••••"
                  />
                </div>

                <Button 
                  type="submit" 
                  variant="outline"
                  className="w-full"
                  disabled={updatePasswordMutation.isPending}
                  data-testid="button-update-password"
                >
                  {updatePasswordMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Updating…
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4 mr-2" />
                      Update password
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* "Give a month, get a month" (only when REFERRALS_ON; never in the iPhone app) */}
          <ReferralCard />

          {/* Help and support */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">Help and support</CardTitle>
              <CardDescription>Answers about exports, Resolve, plans, refunds and privacy</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Link href="/help" className="k-btn-line" data-testid="settings-help">Open the help centre</Link>
              <p className="text-muted-foreground">
                Still stuck? Email <a href={`mailto:${supportEmail}`} className="underline">{supportEmail}</a> from {user.email}.
              </p>
            </CardContent>
          </Card>

          {/* Log out */}
          <Card>
            <CardContent className="pt-6">
              <Button
                variant="outline"
                onClick={() => logoutMutation.mutate()}
                data-testid="button-logout"
                className="w-full"
              >
                Log out
              </Button>
            </CardContent>
          </Card>

          {/* Delete account (App Store guideline 5.1.1(v); on the web too) */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">Delete account</CardTitle>
              <CardDescription>Remove your Kinora account and the data on our server</CardDescription>
            </CardHeader>
            <CardContent>
              <DeleteAccount hasSubscription={!!user.stripeSubscriptionId} />
            </CardContent>
          </Card>
        </div>
      </div>
      
      <Footer />
    </div>
  );
}
