import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  MailCheck,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  buildExportableSiteSnapshot,
  formatAdminSaveError,
  importSiteSnapshot,
  pushAllCurrentDataToFirestore,
} from '../services/dataService';

interface PermanentSyncPanelProps {
  onDataRefresh: () => Promise<void>;
  notify: (msg: string, type?: 'success' | 'error') => void;
}

export const PermanentSyncPanel: React.FC<PermanentSyncPanelProps> = ({
  onDataRefresh,
  notify,
}) => {
  const {
    user,
    isCloudConnected,
    firebaseEmail,
    firebaseEmailVerified,
    connectFirebaseAdmin,
    sendVerificationEmail,
    refreshCloudAuth,
    getAuthHeaderToken,
  } = useAuth();
  const { t } = useLanguage();

  const [cloudEmail, setCloudEmail] = useState(user?.email || '');
  const [cloudPassword, setCloudPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleDownloadSnapshot = async () => {
    setBusy('export');
    try {
      const token = await getAuthHeaderToken();
      const snapshot = await buildExportableSiteSnapshot(token);
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'site-data.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(
        t(
          'site-data.json ডাউনলোড হয়েছে। এই ফাইলটি আপনার হোস্টে index.html এর পাশে (অথবা public/site-data.json হিসেবে বিল্ডের আগে) আপলোড করলে সব ভিজিটরের কাছে পরিবর্তন স্থায়ীভাবে দেখা যাবে।',
          'site-data.json downloaded. Upload it next to index.html on your host (or into public/site-data.json before npm run build) to make all changes permanent for every visitor.',
        ),
        'success',
      );
    } catch (err) {
      notify(formatAdminSaveError(err, t('ব্যাকআপ ডাউনলোড করা যায়নি।', 'Unable to export backup.')), 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('import');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const token = await getAuthHeaderToken();
      const result = await importSiteSnapshot(parsed, token);
      await onDataRefresh();
      notify(
        result.savedToCloud
          ? t(
              `${result.importedSections}টি সেকশন ইমপোর্ট করে ক্লাউড ডাটাবেসে স্থায়ীভাবে সংরক্ষণ করা হয়েছে।`,
              `Imported ${result.importedSections} sections and saved permanently to cloud.`,
            )
          : t(
              `${result.importedSections}টি সেকশন ইমপোর্ট হয়েছে। সব ভিজিটরের জন্য স্থায়ী করতে ক্লাউড সিংক যুক্ত করুন অথবা site-data.json হোস্টে আপলোড করুন।`,
              `Imported ${result.importedSections} sections locally. Connect cloud sync or upload site-data.json to your host to make it permanent for all visitors.`,
            ),
        'success',
      );
    } catch (err) {
      notify(formatAdminSaveError(err, t('JSON ফাইলটি পড়া যায়নি।', 'Unable to import JSON file.')), 'error');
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
            'ক্লাউড ডাটাবেস সফলভাবে যুক্ত হয়েছে! এখন প্রতিটি পরিবর্তন স্থায়ীভাবে সব ডিভাইস ও ভিজিটরের জন্য সংরক্ষিত হবে।',
            'Cloud database connected! All edits now save permanently across every device and visitor.',
          ),
          'success',
        );
      } else {
        notify(
          t(
            `${result.email} যুক্ত হয়েছে, তবে স্থায়ী ক্লাউড সংরক্ষণের জন্য ইমেইল ভেরিফিকেশন সম্পন্ন করুন।`,
            `${result.email} connected. Please verify your email inbox to enable permanent cloud saves.`,
          ),
          'error',
        );
      }
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('ক্লাউড সংযোগ ব্যর্থ হয়েছে।', 'Failed to connect cloud account.'),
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
          `মোট ${syncedCount}টি আইটেম সফলভাবে ক্লাউড ডাটাবেসে স্থায়ীভাবে সংরক্ষিত হয়েছে।`,
          `Pushed ${syncedCount} items permanently to the cloud database.`,
        ),
        'success',
      );
    } catch (err) {
      notify(formatAdminSaveError(err, t('ক্লাউডে সিংক করা যায়নি।', 'Cloud sync failed.')), 'error');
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
          'আপনার ইমেইলে ভেরিফিকেশন লিংক পাঠানো হয়েছে। ইনবক্স/স্প্যাম চেক করে লিংকে ক্লিক করুন।',
          'Verification email sent. Check your inbox or spam folder and click the link.',
        ),
        'success',
      );
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('ভেরিফিকেশন ইমেইল পাঠানো যায়নি।', 'Unable to send verification email.'),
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
          t(
            'ইমেইল ভেরিফিকেশন নিশ্চিত হয়েছে! এখন ক্লাউড ডাটাবেসে স্থায়ীভাবে সংরক্ষণ সক্রিয়।',
            'Email verified! Permanent cloud saves are now active.',
          ),
          'success',
        );
      } else {
        notify(
          t(
            'এখনো ভেরিফিকেশন শনাক্ত হয়নি। ইমেইলের লিংকে ক্লিক করে আবার চেষ্টা করুন।',
            'Not verified yet. Click the link in your email inbox and try again.',
          ),
          'error',
        );
      }
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('স্ট্যাটাস রিফ্রেশ করা যায়নি।', 'Unable to refresh status.'),
        'error',
      );
    } finally {
      setBusy(null);
    }
  };

  const needsVerification = Boolean(firebaseEmail && !firebaseEmailVerified);

  return (
    <div className="rounded-2xl border theme-border theme-surface-solid p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          {isCloudConnected ? (
            <Cloud className="w-5 h-5 text-emerald-500 mt-0.5 shrink-0" />
          ) : (
            <CloudOff className="w-5 h-5 text-amber-500 mt-0.5 shrink-0" />
          )}
          <div>
            <h2 className="font-display text-base font-bold theme-text-primary">
              {t(
                'স্থায়ী লাইভ সেভ ও স্ট্যাটিক হোস্টিং সিংক',
                'Permanent Live Sync & Static Hosting Backup',
              )}
            </h2>
            <p className="text-xs theme-text-muted mt-0.5 max-w-2xl">
              {isCloudConnected
                ? t(
                    'আপনার অ্যাডমিন প্যানেল ক্লাউড ডাটাবেসের সাথে যুক্ত আছে। যেকোনো পরিবর্তন সাথে সাথেই সব ভিজিটরের কাছে স্থায়ীভাবে লাইভ হবে।',
                    'Connected to the cloud database. Every edit saved in Admin is immediately permanent for all visitors on every device.',
                  )
                : t(
                    'শুধু dist/ ফোল্ডার পাবলিক হোস্টে আপলোড করলে পরিবর্তন স্থায়ী করতে নিচের যেকোনো একটি পদ্ধতি ব্যবহার করুন: (১) ক্লাউড ডাটাবেস যুক্ত করুন অথবা (২) site-data.json ডাউনলোড করে হোস্টে আপলোড করুন।',
                    'When uploading only the static dist/ folder to public hosting, use either: (1) Cloud Database sync for automatic live updates, or (2) download site-data.json and upload it alongside index.html.',
                  )}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-semibold ${
            isCloudConnected
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
          }`}
        >
          {isCloudConnected ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t('ক্লাউড সিংক সক্রিয়', 'Cloud Sync Active')}</span>
            </>
          ) : needsVerification ? (
            <>
              <MailCheck className="w-3.5 h-3.5" />
              <span>{t('ইমেইল ভেরিফাই বাকি', 'Verification Required')}</span>
            </>
          ) : (
            <>
              <CloudOff className="w-3.5 h-3.5" />
              <span>{t('শুধু এই ব্রাউজারে সেভ হচ্ছে', 'Browser-Only Mode')}</span>
            </>
          )}
        </span>
      </div>

      {isCloudConnected && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs theme-text-primary">
            <span className="font-semibold">{t('যুক্ত ক্লাউড অ্যাকাউন্ট:', 'Connected account:')}</span>{' '}
            <span className="font-mono-tabular">{firebaseEmail}</span>
          </div>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handlePushToCloud}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl brand-btn-primary text-xs font-semibold disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy === 'push' ? 'animate-spin' : ''}`} />
            <span>
              {busy === 'push'
                ? t('সিংক হচ্ছে...', 'Syncing...')
                : t('সব বর্তমান পরিবর্তন ক্লাউডে পুশ করুন', 'Push All Current Data to Cloud')}
            </span>
          </button>
        </div>
      )}

      {needsVerification && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
          <p className="text-xs theme-text-primary leading-relaxed">
            {t(
              `আপনার ক্লাউড অ্যাকাউন্ট (${firebaseEmail}) ভেরিফাই করা হয়নি। স্থায়ী ক্লাউড সেভ চালু করতে ইমেইল ভেরিফিকেশন লিংকে ক্লিক করুন।`,
              `Your cloud account (${firebaseEmail}) is not verified yet. Click the verification link in your email to unlock permanent cloud saves.`,
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleSendVerification}
              className="px-4 py-2 rounded-xl brand-btn-primary text-xs font-semibold disabled:opacity-60"
            >
              {t('ভেরিফিকেশন ইমেইল পাঠান', 'Send Verification Email')}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleRefreshVerification}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl brand-btn-secondary text-xs font-semibold disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy === 'refresh' ? 'animate-spin' : ''}`} />
              <span>{t('ভেরিফিকেশন চেক করুন', 'Refresh Verification Status')}</span>
            </button>
          </div>
        </div>
      )}

      {!isCloudConnected && !needsVerification && (
        <form
          onSubmit={handleConnectCloud}
          className="rounded-xl border theme-border theme-surface-muted p-4 space-y-3"
        >
          <div className="space-y-1">
            <p className="text-xs font-bold theme-text-primary">
              {t(
                'পদ্ধতি ১: সরাসরি ক্লাউড ডাটাবেসে যুক্ত করুন (স্বয়ংক্রিয় স্থায়ী সেভ)',
                'Option 1: Connect Live Cloud Database (Automatic Permanent Saves)',
              )}
            </p>
            <p className="text-[11px] theme-text-muted leading-relaxed">
              {t(
                'Firebase Console → Authentication → Sign-in method থেকে Email/Password চালু করে আপনার অ্যাডমিন ইমেইল ও পাসওয়ার্ড দিয়ে যুক্ত করুন।',
                'Enable Email/Password in Firebase Console → Authentication → Sign-in method once, then sign in here to save every edit permanently to the cloud.',
              )}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="email"
              required
              value={cloudEmail}
              onChange={(e) => setCloudEmail(e.target.value)}
              placeholder="nazmulanammollah@gmail.com"
              className="px-3.5 py-2 rounded-xl border theme-input text-xs"
            />
            <input
              type="password"
              required
              value={cloudPassword}
              onChange={(e) => setCloudPassword(e.target.value)}
              placeholder={t('ক্লাউড পাসওয়ার্ড', 'Cloud account password')}
              className="px-3.5 py-2 rounded-xl border theme-input text-xs"
            />
            <button
              type="submit"
              disabled={busy !== null}
              className="px-4 py-2 rounded-xl brand-btn-primary text-xs font-semibold disabled:opacity-60"
            >
              {busy === 'connect'
                ? t('যুক্ত হচ্ছে...', 'Connecting...')
                : t('ক্লাউড সিংক চালু করুন', 'Connect Cloud Sync')}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border theme-border theme-surface-muted p-4 space-y-3">
        <div className="space-y-1">
          <p className="text-xs font-bold theme-text-primary">
            {t(
              'পদ্ধতি ২: স্ট্যাটিক dist/ হোস্টিংয়ের জন্য site-data.json এক্সপোর্ট ও ইমপোর্ট',
              'Option 2: Export / Import site-data.json for Static dist/ Hosting',
            )}
          </p>
          <p className="text-[11px] theme-text-muted leading-relaxed">
            {t(
              'অ্যাডমিনে সব পরিবর্তন করার পর নিচে থেকে site-data.json ডাউনলোড করুন এবং আপনার হোস্টে index.html এর পাশে আপলোড করুন (অথবা বিল্ডের আগে public/site-data.json ফাইলে রেখে npm run build দিন)। এতে কোনো ব্যাকএন্ড ছাড়াই সব ভিজিটরের কাছে স্থায়ীভাবে আপনার আপডেট দেখাবে।',
              'After editing in Admin, download site-data.json and upload it right next to index.html on your host (or place it in public/site-data.json before running npm run build). Every visitor worldwide will immediately see your permanent updates.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleDownloadSnapshot}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl brand-btn-primary text-xs font-semibold disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {busy === 'export'
                ? t('তৈরি হচ্ছে...', 'Exporting...')
                : t('site-data.json ডাউনলোড করুন', 'Download site-data.json')}
            </span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl brand-btn-secondary text-xs font-semibold disabled:opacity-60"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>
              {busy === 'import'
                ? t('ইমপোর্ট হচ্ছে...', 'Importing...')
                : t('ব্যাকআপ JSON ইমপোর্ট করুন', 'Import site-data.json')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
