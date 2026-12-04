"use client";

import * as React from "react";
import type { Session, User } from "@supabase/supabase-js";
import { ApiClientError, getApiErrorMessage } from "@/lib/api-client";
import {
  getMyProfile,
  syncUserProfile,
  updateMyProfile,
} from "@/lib/api/auth";
import { isSupabaseEnvConfigured } from "@/lib/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  AuthProfile,
  SyncUserInput,
  UpdateProfileInput,
} from "@/types/api";

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: AuthProfile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isConfigured: boolean;
  authError: string | null;
  clearAuthError: () => void;
  getAccessToken: () => Promise<string | null>;
  syncSession: (
    accessToken: string,
    userId: string,
    payload?: SyncUserInput
  ) => Promise<AuthProfile | null>;
  refreshProfile: () => Promise<AuthProfile | null>;
  updateProfile: (payload: UpdateProfileInput) => Promise<AuthProfile>;
  signOut: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

const TOKEN_REFRESH_BUFFER_SECONDS = 30;

export function AuthProvider({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const isConfigured = isSupabaseEnvConfigured();

  const [session, setSession] = React.useState<Session | null>(null);
  const [user, setUser] = React.useState<User | null>(null);
  const [profile, setProfile] = React.useState<AuthProfile | null>(null);
  const [isLoading, setIsLoading] = React.useState<boolean>(isConfigured);
  const [authError, setAuthError] = React.useState<string | null>(null);

  const profileRef = React.useRef<AuthProfile | null>(null);
  const sessionRef = React.useRef<Session | null>(null);

  const lastSyncedUserIdRef = React.useRef<string | null>(null);
  const inFlightSyncRef = React.useRef<{
    key: string;
    promise: Promise<AuthProfile | null>;
  } | null>(null);

  const setProfileSynced = React.useCallback((next: AuthProfile | null) => {
    profileRef.current = next;
    setProfile(next);
  }, []);

  const setSessionSynced = React.useCallback((next: Session | null) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  const clearAuthError = React.useCallback(() => {
    setAuthError(null);
  }, []);

  const handleExpiredOrBlockedSession = React.useCallback(
    async (error: ApiClientError) => {
      if (error.isUnauthorized || error.code === "ACCOUNT_INACTIVE") {
        lastSyncedUserIdRef.current = null;
        setProfileSynced(null);
        setSessionSynced(null);
        setUser(null);
        setAuthError(error.message);
        if (isConfigured) {
          try {
            await getSupabaseBrowserClient().auth.signOut({ scope: "local" });
          } catch {
            // Ignore local sign-out cleanup failures.
          }
        }
      } else {
        setAuthError(getApiErrorMessage(error));
      }
    },
    [isConfigured, setProfileSynced, setSessionSynced]
  );

  const syncSession = React.useCallback(
    async (
      accessToken: string,
      userId: string,
      payload?: SyncUserInput
    ): Promise<AuthProfile | null> => {
      const hasExplicitPayload = Boolean(
        payload && (payload.fullName !== undefined || payload.avatarUrl !== undefined)
      );
      const dedupeKey = `${userId}:${hasExplicitPayload ? "explicit" : "auto"}`;

      if (
        !hasExplicitPayload &&
        lastSyncedUserIdRef.current === userId &&
        profileRef.current?.id === userId
      ) {
        return profileRef.current;
      }

      if (inFlightSyncRef.current?.key === dedupeKey) {
        return inFlightSyncRef.current.promise;
      }

      const promise = (async () => {
        try {
          const synced = await syncUserProfile(accessToken, payload ?? {});
          lastSyncedUserIdRef.current = synced.id;
          setProfileSynced(synced);
          setAuthError(null);
          return synced;
        } catch (error) {
          if (error instanceof ApiClientError) {
            await handleExpiredOrBlockedSession(error);
          } else if (
            !(error instanceof DOMException && error.name === "AbortError")
          ) {
            setAuthError(getApiErrorMessage(error));
          }
          return null;
        } finally {
          if (inFlightSyncRef.current?.key === dedupeKey) {
            inFlightSyncRef.current = null;
          }
        }
      })();

      inFlightSyncRef.current = { key: dedupeKey, promise };
      return promise;
    },
    [handleExpiredOrBlockedSession, setProfileSynced]
  );

  const getAccessToken = React.useCallback(async (): Promise<string | null> => {
    if (!isConfigured) {
      return null;
    }

    const current = sessionRef.current;
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (
      current?.access_token &&
      (!current.expires_at ||
        current.expires_at - nowSeconds > TOKEN_REFRESH_BUFFER_SECONDS)
    ) {
      return current.access_token;
    }

    const supabase = getSupabaseBrowserClient();
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session) {
      return null;
    }

    const refreshedExpiresAt = data.session.expires_at ?? 0;
    if (
      refreshedExpiresAt &&
      refreshedExpiresAt - nowSeconds <= TOKEN_REFRESH_BUFFER_SECONDS
    ) {
      const { data: refreshed, error: refreshError } =
        await supabase.auth.refreshSession();
      if (refreshError || !refreshed.session) {
        return null;
      }
      setSessionSynced(refreshed.session);
      setUser(refreshed.session.user);
      return refreshed.session.access_token;
    }

    setSessionSynced(data.session);
    setUser(data.session.user);
    return data.session.access_token;
  }, [isConfigured, setSessionSynced]);

  const refreshProfile = React.useCallback(async (): Promise<AuthProfile | null> => {
    const token = await getAccessToken();
    const currentUser = sessionRef.current?.user ?? user;
    if (!token || !currentUser) {
      setProfileSynced(null);
      return null;
    }

    try {
      const nextProfile = await getMyProfile(token);
      lastSyncedUserIdRef.current = nextProfile.id;
      setProfileSynced(nextProfile);
      setAuthError(null);
      return nextProfile;
    } catch (error) {
      if (
        error instanceof ApiClientError &&
        error.code === "USER_NOT_PROVISIONED"
      ) {
        return syncSession(token, currentUser.id);
      }
      if (error instanceof ApiClientError) {
        await handleExpiredOrBlockedSession(error);
      } else {
        setAuthError(getApiErrorMessage(error));
      }
      return null;
    }
  }, [getAccessToken, handleExpiredOrBlockedSession, setProfileSynced, syncSession, user]);

  const updateProfile = React.useCallback(
    async (payload: UpdateProfileInput): Promise<AuthProfile> => {
      const token = await getAccessToken();
      if (!token) {
        throw new ApiClientError({
          status: 401,
          code: "UNAUTHORIZED",
          message: "Your session has expired. Please sign in again.",
        });
      }

      try {
        const updated = await updateMyProfile(token, payload);
        setProfileSynced(updated);
        setAuthError(null);
        return updated;
      } catch (error) {
        if (error instanceof ApiClientError && error.isUnauthorized) {
          await handleExpiredOrBlockedSession(error);
        }
        throw error;
      }
    },
    [getAccessToken, handleExpiredOrBlockedSession, setProfileSynced]
  );

  const signOut = React.useCallback(async () => {
    lastSyncedUserIdRef.current = null;
    inFlightSyncRef.current = null;
    setProfileSynced(null);
    setSessionSynced(null);
    setUser(null);
    setAuthError(null);

    if (isConfigured) {
      const supabase = getSupabaseBrowserClient();
      await supabase.auth.signOut();
    }
  }, [isConfigured, setProfileSynced, setSessionSynced]);

  React.useEffect(() => {
    if (!isConfigured) {
      return;
    }

    let active = true;
    const supabase = getSupabaseBrowserClient();

    const applySession = async (
      nextSession: Session | null,
      eventName?: string
    ) => {
      if (!active) return;

      setSessionSynced(nextSession);
      setUser(nextSession?.user ?? null);

      if (!nextSession?.access_token || !nextSession.user) {
        lastSyncedUserIdRef.current = null;
        setProfileSynced(null);
        setIsLoading(false);
        return;
      }

      const isAlreadySynced =
        lastSyncedUserIdRef.current === nextSession.user.id &&
        profileRef.current?.id === nextSession.user.id;

      if (eventName === "TOKEN_REFRESHED" && isAlreadySynced) {
        setIsLoading(false);
        return;
      }

      await syncSession(nextSession.access_token, nextSession.user.id);
      if (active) {
        setIsLoading(false);
      }
    };

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setAuthError(error.message);
          setIsLoading(false);
          return;
        }
        return applySession(data.session ?? null, "INITIAL_SESSION");
      })
      .catch(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;

      if (event === "SIGNED_OUT") {
        lastSyncedUserIdRef.current = null;
        inFlightSyncRef.current = null;
        setSessionSynced(null);
        setUser(null);
        setProfileSynced(null);
        setAuthError(null);
        setIsLoading(false);
        return;
      }

      void applySession(nextSession ?? null, event);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [isConfigured, setProfileSynced, setSessionSynced, syncSession]);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      profile,
      isLoading,
      isAuthenticated: Boolean(user && session),
      isConfigured,
      authError,
      clearAuthError,
      getAccessToken,
      syncSession,
      refreshProfile,
      updateProfile,
      signOut,
    }),
    [
      user,
      session,
      profile,
      isLoading,
      isConfigured,
      authError,
      clearAuthError,
      getAccessToken,
      syncSession,
      refreshProfile,
      updateProfile,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
