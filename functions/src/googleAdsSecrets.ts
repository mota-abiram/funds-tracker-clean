import { defineSecret } from "firebase-functions/params";

export const googleAdsClientIdSecret = defineSecret("GOOGLE_CLIENT_ID");
export const googleAdsClientSecretSecret = defineSecret("GOOGLE_CLIENT_SECRET");
export const googleAdsDeveloperTokenSecret = defineSecret("GOOGLE_DEVELOPER_TOKEN");
export const googleAdsRefreshTokenSecret = defineSecret("GOOGLE_REFRESH_TOKEN");
export const googleAdsMccIdSecret = defineSecret("GOOGLE_MCC_ID");
// Optional: a second Google Ads manager account. Some clients' Google Ads
// accounts are linked under a different MCC than the primary one, so both
// need to be checked to find the right login-customer-id for each client.
export const googleAdsMccId2Secret = defineSecret("GOOGLE_MCC_ID_2");

export const googleAdsSecrets = [
  googleAdsClientIdSecret,
  googleAdsClientSecretSecret,
  googleAdsDeveloperTokenSecret,
  googleAdsRefreshTokenSecret,
  googleAdsMccIdSecret,
  googleAdsMccId2Secret,
];

export interface GoogleAdsCredentials {
  clientId: string;
  clientSecret: string;
  developerToken: string;
  refreshToken: string;
  mccIds: string[];
}

export const readGoogleAdsCredentials = (): GoogleAdsCredentials => {
  const mccIds = [googleAdsMccIdSecret.value(), googleAdsMccId2Secret.value()]
    .map((id) => id.replace(/-/g, "").trim())
    .filter((id) => id.length > 0);

  return {
    clientId: googleAdsClientIdSecret.value(),
    clientSecret: googleAdsClientSecretSecret.value(),
    developerToken: googleAdsDeveloperTokenSecret.value(),
    refreshToken: googleAdsRefreshTokenSecret.value(),
    mccIds,
  };
};
