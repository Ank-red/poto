/** MiAuth / Mastodon OAuth 2.0 PKCE コールバック復帰フローを処理するヘルパー */
import {
  consumePendingAuthSession,
  PENDING_MASTODON_OAUTH_KEY,
  PENDING_MIAUTH_KEY,
  type PendingMastodonOAuthSession,
  type PendingMiAuthSession,
} from "../core/pendingAuthSession";
import { mastodonTargetService } from "../core/targetMastodon";
import {
  misskeyTargetService,
  resolveValidatedMiAuthSessionId,
} from "../core/targetMisskey";
import type { AppSettings } from "../core/types";
import { cleanCurrentUrlQuery } from "./appVmHelpers";
import type { NoticeBanner } from "./appVmTypes";
import type { OnboardingStepId } from "./onboardingState.svelte.ts";

/** OAuth コールバック完了時の復帰先・通知・設定更新コールバック群 */
export interface AuthRedirectHost {
  getSettings: () => AppSettings;
  saveSettings: (next: AppSettings) => void;
  setNotice: (banner: NoticeBanner | null) => void;
  navigateToOnboarding: (step: OnboardingStepId) => void;
  openSettingsFromCompose: () => void;
}

/**
 * URL クエリを確認し、MiAuth または Mastodon OAuth コールバックであれば処理を実行する。
 */
export async function handleOAuthRedirectFlow(
  host: AuthRedirectHost,
): Promise<boolean> {
  if (typeof window === "undefined") {
    return false;
  }

  const params = new URLSearchParams(window.location.search);

  if (params.get("miauth") === "1") {
    return completeMiAuthRedirect(params, host);
  }

  if (params.get("mastodon_oauth") === "1") {
    return completeMastodonOAuthRedirect(params, host);
  }

  return false;
}

async function completeMiAuthRedirect(
  params: URLSearchParams,
  host: AuthRedirectHost,
): Promise<boolean> {
  const consumed =
    consumePendingAuthSession<PendingMiAuthSession>(PENDING_MIAUTH_KEY);
  cleanCurrentUrlQuery();

  if (consumed.status === "missing") {
    host.setNotice({
      tone: "warning",
      text: "Misskey MiAuth のセッション情報が見つかりませんでした。もう一度お試しください。",
    });
    return false;
  }

  if (consumed.status === "invalid") {
    return false;
  }

  const pending = consumed.data;
  const validatedSession = resolveValidatedMiAuthSessionId(params, pending);
  if (!validatedSession.ok) {
    host.setNotice({
      tone: "warning",
      text: validatedSession.error,
    });
    return false;
  }

  try {
    const result = await misskeyTargetService.checkMiAuth(
      pending.endpoint,
      validatedSession.sessionId,
    );

    if (!result.ok || !result.token) {
      host.setNotice({
        tone: "warning",
        text: "Misskey の認可が完了していませんでした（キャンセルされた可能性があります）。",
      });
    } else {
      const meta = await misskeyTargetService
        .fetchMeta(pending.endpoint)
        .catch(() => null);

      const current = host.getSettings();
      const nextSettings: AppSettings = {
        ...current,
        targets: current.targets.map((target) => {
          if (target.id !== pending.targetId) {
            return target;
          }
          return {
            ...target,
            endpoint: pending.endpoint,
            token: result.token,
            accountHandle: result.username ?? target.accountHandle,
            name:
              meta && (target.name === "Misskey" || target.name.trim() === "")
                ? meta.name
                : target.name,
            maxTextLength: meta?.maxNoteTextLength ?? target.maxTextLength,
            enabled: true,
          };
        }),
      };

      host.saveSettings(nextSettings);

      const userLabel = result.username ? `@${result.username}` : "Misskey";
      host.setNotice({
        tone: "success",
        text: `${userLabel} の MiAuth 連携が完了しました！`,
      });
    }
  } catch (error: unknown) {
    host.setNotice({
      tone: "warning",
      text:
        error instanceof Error
          ? `MiAuth 連携エラー: ${error.message}`
          : "Misskey MiAuth 連携の確認に失敗しました。",
    });
  }

  if (pending.returnTo === "onboarding") {
    host.navigateToOnboarding("misskey");
    return true;
  }

  if (pending.returnTo === "settings") {
    host.openSettingsFromCompose();
    return true;
  }

  return false;
}

async function completeMastodonOAuthRedirect(
  params: URLSearchParams,
  host: AuthRedirectHost,
): Promise<boolean> {
  const consumed = consumePendingAuthSession<PendingMastodonOAuthSession>(
    PENDING_MASTODON_OAUTH_KEY,
  );
  cleanCurrentUrlQuery();

  if (consumed.status === "missing") {
    host.setNotice({
      tone: "warning",
      text: "Mastodon OAuth のセッション情報が見つかりませんでした。もう一度お試しください。",
    });
    return false;
  }

  if (consumed.status === "invalid") {
    return false;
  }

  const pending = consumed.data;
  const oauthError = params.get("error");
  const code = params.get("code") ?? "";
  const state = params.get("state") ?? "";

  if (oauthError) {
    const description = params.get("error_description") || oauthError;
    host.setNotice({
      tone: "warning",
      text: `Mastodon の認可がキャンセルまたは拒否されました (${description})`,
    });
  } else if (!code || !state || state !== pending.state) {
    host.setNotice({
      tone: "warning",
      text: "Mastodon OAuth の状態検証に失敗しました。もう一度連携をお試しください。",
    });
  } else {
    try {
      const tokenRes = await mastodonTargetService.exchangeCodeForToken(
        pending.endpoint,
        {
          clientId: pending.clientId,
          clientSecret: pending.clientSecret,
          code,
          redirectUri: pending.redirectUri,
          codeVerifier: pending.codeVerifier,
        },
      );

      const verified = await mastodonTargetService
        .verifyConnection(pending.endpoint, tokenRes.accessToken)
        .catch(() => null);

      const current = host.getSettings();
      const nextSettings: AppSettings = {
        ...current,
        targets: current.targets.map((target) => {
          if (target.id !== pending.targetId) {
            return target;
          }
          return {
            ...target,
            endpoint: pending.endpoint,
            token: tokenRes.accessToken,
            accountHandle: verified?.username ?? target.accountHandle,
            name:
              verified &&
              (target.name === "Mastodon" || target.name.trim() === "")
                ? verified.info.title
                : target.name,
            maxTextLength: verified?.info.maxTextLength ?? target.maxTextLength,
            maxFiles: verified
              ? Math.min(verified.info.maxFiles, 20)
              : target.maxFiles,
            mastodonSupportedMimeTypes:
              verified?.info.supportedMimeTypes ??
              target.mastodonSupportedMimeTypes,
            enabled: true,
          };
        }),
      };

      host.saveSettings(nextSettings);

      const userLabel = verified?.username
        ? `@${verified.username}`
        : "Mastodon";
      host.setNotice({
        tone: "success",
        text: `${userLabel} との Mastodon OAuth 2.0 連携が完了しました！`,
      });
    } catch (error: unknown) {
      host.setNotice({
        tone: "warning",
        text:
          error instanceof Error
            ? `Mastodon OAuth 連携エラー: ${error.message}`
            : "Mastodon OAuth 連携の確認に失敗しました。",
      });
    }
  }

  if (pending.returnTo === "onboarding") {
    host.navigateToOnboarding("mastodon");
    return true;
  }

  if (pending.returnTo === "settings") {
    host.openSettingsFromCompose();
    return true;
  }

  return false;
}
