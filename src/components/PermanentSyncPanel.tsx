import React, { useState } from 'react';
import { CheckCircle2, Cloud, CloudOff, MailCheck, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { formatAdminSaveError, pushAllCurrentDataToFirestore } from '../services/dataService';

interface PermanentSyncPanelProps {
  onDataRefresh: () => Promise<void>;
  notify: (msg: string, type?: 'success' | 'error') => void;
}

export const PermanentSyncPanel: React.FC<PermanentSyncPanelProps> = ({
  onDataRefresh,
  notify,
}) => {
  const {
    isCloudConnected,
    firebaseEmail,
    firebaseEmailVerified,
    signInWithGoogle,
    connectFirebaseAdmin,
    sendVerificationEmail,
    refreshCloudAuth,
    getAuthHeaderToken,
  } = useAuth();
  const { t } = useLanguage();

  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudPassword, setCloudPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const handleGoogleConnect = async () => {
    setBusy('google');
    try {
      const mapped = await signInWithGoogle();
      if (mapped.role === 'admin') {
        notify(
          t(
            `${mapped.email} দিয়ে ক্লাউড ডাটাবেস যুক্ত হয়েছে। এখন সব পরিবর্তন গিটহাব পেজেও লাইভ আপডেট হবে।`,
            `Connected ${mapped.email} to cloud database. Changes now sync live everywhere.`,
          ),
          'success',
        );
      } else {
        notify(
          t(
            'এই গুগল অ্যাকাউন্টটি অ্যাডমিন হিসেবে অনুমোদিত নয়। nazmulanammollah@gmail.com ব্যবহার করুন।',
            'This Google account is not an authorized admin. Please use nazmulanammollah@gmail.com.',
          ),
          'error',
        );
      }
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('গুগল সাইন-ইন ব্যর্থ হয়েছে।', 'Google sign-in failed.'),
        'error',
      );
    } finally {
      setBusy(null);
    }
  };

  const handleConnectCloud = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('connect');
    try {
      const result = await connectFirebaseAdmin(cloudEmail, cloudPassword);
      setCloudPassword('');
      if (result.verified) {
        notify(
          t(
            'ক্লাউড ডাটাবেস যুক্ত হয়েছে। এখন সব পরিবর্তন স্থায়ীভাবে সংরক্ষিত হবে।',
            'Cloud database connected. All changes now save permanently.',
          ),
          'success',
        );
      } else {
        notify(
          t(
            `${result.email} যুক্ত হয়েছে। স্থায়ী সংরক্ষণের জন্য ইমেইল ভেরিফাই করুন।`,
            `${result.email} connected. Verify your email to enable cloud saves.`,
          ),
          'error',
        );
      }
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('সংযোগ ব্যর্থ হয়েছে।', 'Failed to connect.'),
        'error',
      );
    } finally {
      setBusy(null);
    }
  };

  const handlePushToCloud = async () => {
    setBusy('push');
    try {
      const token = await getAuthHeaderToken();
      const { syncedCount } = await pushAllCurrentDataToFirestore(token);
      await onDataRefresh();
      notify(
        t(
          `${syncedCount}টি আইটেম ক্লাউডে সিংক হয়েছে।`,
          `Synced ${syncedCount} items to cloud.`,
        ),
        'success',
      );
    } catch (err) {
      notify(formatAdminSaveError(err, t('সিংক করা যায়নি।', 'Cloud sync failed.')), 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleSendVerification = async () => {
    setBusy('verify');
    try {
      await sendVerificationEmail();
      notify(
        t(
          'ভেরিফিকেশন ইমেইল পাঠানো হয়েছে। ইনবক্স চেক করুন।',
          'Verification email sent. Check your inbox.',
        ),
        'success',
      );
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('ইমেইল পাঠানো যায়নি।', 'Unable to send email.'),
        'error',
      );
    } finally {
      setBusy(null);
    }
  };

  const handleRefreshVerification = async () => {
    setBusy('refresh');
    try {
      const verified = await refreshCloudAuth();
      if (verified) {
        notify(
          t('ইমেইল ভেরিফাই সম্পন্ন হয়েছে।', 'Email verified. Cloud sync is active.'),
          'success',
        );
      } else {
        notify(
          t('এখনো ভেরিফাই হয়নি। লিংকে ক্লিক করে আবার চেষ্টা করুন।', 'Not verified yet. Click the link in your email and retry.'),
          'error',
        );
      }
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('রিফ্রেশ করা যায়নি।', 'Unable to refresh status.'),
        'error',
      );
    } finally {
      setBusy(null);
    }
  };

  const needsVerification = Boolean(firebaseEmail && !firebaseEmailVerified);

  return (
    <div className="rounded-xl border theme-border theme-surface-solid p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {isCloudConnected ? (
            <Cloud className="w-5 h-5 text-emerald-500 shrink-0" />
          ) : (
            <CloudOff className="w-5 h-5 text-amber-500 shrink-0" />
          )}
          <div>
            <h2 className="font-display text-base font-semibold theme-text-primary">
              {t('ক্লাউড ডাটাবেস', 'Cloud Database')}
            </h2>
            <p className="text-xs theme-text-muted">
              {isCloudConnected
                ? t('সব পরিবর্তন সরাসরি ক্লাউডে সংরক্ষিত হচ্ছে।', 'All edits save directly to the cloud.')
                : t('স্থায়ীভাবে সংরক্ষণের জন্য আপনার অ্যাডমিন অ্যাকাউন্ট যুক্ত করুন।', 'Connect your admin account to save changes to the cloud.')}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
            isCloudConnected
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-amber-600 dark:text-amber-400'
          }`}
        >
          {isCloudConnected ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t('যুক্ত', 'Connected')}</span>
            </>
          ) : needsVerification ? (
            <>
              <MailCheck className="w-3.5 h-3.5" />
              <span>{t('ভেরিফাই বাকি', 'Unverified')}</span>
            </>
          ) : (
            <span>{t('যুক্ত নয়', 'Not connected')}</span>
          )}
        </span>
      </div>

      {isCloudConnected && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t theme-border">
          <p className="text-xs theme-text-secondary font-mono-tabular">{firebaseEmail}</p>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handlePushToCloud}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg brand-btn-secondary text-xs font-semibold disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy === 'push' ? 'animate-spin' : ''}`} />
            <span>{busy === 'push' ? t('সিংক হচ্ছে...', 'Syncing...') : t('এখন সিংক করুন', 'Sync Now')}</span>
          </button>
        </div>
      )}

      {needsVerification && (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t theme-border">
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleSendVerification}
            className="px-3.5 py-2 rounded-lg brand-btn-primary text-xs font-semibold disabled:opacity-60"
          >
            {t('ভেরিফিকেশন ইমেইল পাঠান', 'Send Verification Email')}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleRefreshVerification}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg brand-btn-secondary text-xs font-semibold disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy === 'refresh' ? 'animate-spin' : ''}`} />
            <span>{t('স্ট্যাটাস রিফ্রেশ', 'Refresh Status')}</span>
          </button>
        </div>
      )}

      {!isCloudConnected && !needsVerification && (
        <div className="space-y-3 pt-2 border-t theme-border">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <p className="text-xs theme-text-secondary">
              {t(
                'গিটহাব পেজে ও সব ডিভাইসে লাইভ আপডেট পেতে Google (nazmulanammollah@gmail.com) দিয়ে যুক্ত হন।',
                'Connect with Google (nazmulanammollah@gmail.com) so edits sync live to GitHub Pages and all devices.',
              )}
            </p>
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleGoogleConnect}
              className="px-4 py-2 rounded-lg brand-btn-primary text-xs font-semibold disabled:opacity-60 shrink-0"
            >
              {busy === 'google'
                ? t('যুক্ত হচ্ছে...', 'Connecting...')
                : t('Google দিয়ে যুক্ত করুন', 'Connect with Google')}
            </button>
          </div>
          <form onSubmit={handleConnectCloud} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="email"
              required
              aria-label={t('ক্লাউড ইমেইল', 'Cloud email')}
              value={cloudEmail}
              onChange={(e) => setCloudEmail(e.target.value)}
              placeholder="nazmulanammollah@gmail.com"
              className="px-3 py-2 rounded-lg border theme-input text-xs"
            />
            <input
              type="password"
              required
              aria-label={t('ক্লাউড পাসওয়ার্ড', 'Cloud password')}
              value={cloudPassword}
              onChange={(e) => setCloudPassword(e.target.value)}
              placeholder={t('পাসওয়ার্ড', 'Password')}
              className="px-3 py-2 rounded-lg border theme-input text-xs"
            />
            <button
              type="submit"
              disabled={busy !== null}
              className="px-4 py-2 rounded-lg brand-btn-secondary text-xs font-semibold disabled:opacity-60"
            >
              {busy === 'connect' ? t('যুক্ত হচ্ছে...', 'Connecting...') : t('যুক্ত করুন', 'Connect')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
