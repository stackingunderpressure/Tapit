import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthGate } from './features/auth/AuthGate.tsx';
import { LoginPage } from './features/auth/LoginPage.tsx';
import { AuthCallback } from './features/auth/AuthCallback.tsx';
import { WalletGuide } from './features/auth/WalletGuide.tsx';
import { isSovereign } from './shared/lib/sovereign.ts';
import { UpdateBanner } from './features/wallet-core/UpdateBanner.tsx';

// wallet-core + settings are the largest chunks — keep them lazy so
// the login surface ships without them. The shell painted in
// index.html is what the user sees until WalletProvider resolves.
const WalletProvider = lazy(() =>
  import('./features/wallet-core/WalletProvider.tsx').then((m) => ({
    default: m.WalletProvider,
  })),
);
const HomeScreen = lazy(() =>
  import('./features/wallet-core/HomeScreen.tsx').then((m) => ({
    default: m.HomeScreen,
  })),
);
const SettingsScreen = lazy(() =>
  import('./features/settings/SettingsScreen.tsx').then((m) => ({
    default: m.SettingsScreen,
  })),
);
const JournalDetail = lazy(() =>
  import('./features/journal/JournalDetail.tsx').then((m) => ({
    default: m.JournalDetail,
  })),
);
const SignApprovalScreen = lazy(() =>
  import('./features/sign-request/SignApprovalScreen.tsx').then((m) => ({
    default: m.SignApprovalScreen,
  })),
);
const VerifyProofScreen = lazy(() =>
  import('./features/disclosure/VerifyProofScreen.tsx').then((m) => ({
    default: m.VerifyProofScreen,
  })),
);
const CaptureScreen = lazy(() =>
  import('./features/capture/CaptureScreen.tsx').then((m) => ({
    default: m.CaptureScreen,
  })),
);
const JoinScreen = lazy(() =>
  import('./features/connections/JoinScreen.tsx').then((m) => ({
    default: m.JoinScreen,
  })),
);
const InboxScreen = lazy(() =>
  import('./features/inbox/InboxScreen.tsx').then((m) => ({
    default: m.InboxScreen,
  })),
);
const ShowProofScreen = lazy(() =>
  import('./features/proof-collection/ShowProofScreen.tsx').then((m) => ({
    default: m.ShowProofScreen,
  })),
);
const ViewProofScreen = lazy(() =>
  import('./features/proof-collection/ViewProofScreen.tsx').then((m) => ({
    default: m.ViewProofScreen,
  })),
);
const MyVaultsScreen = lazy(() =>
  import('./features/sign-request/MyVaultsScreen.tsx').then((m) => ({
    default: m.MyVaultsScreen,
  })),
);

const Pending = (
  <div className="min-h-screen flex items-center justify-center p-6 text-muted text-sm">
    Loading…
  </div>
);

export function App() {
  return (
    <BrowserRouter>
      <UpdateBanner />
      <Routes>
        {/* Sovereign build: no sign-in, so the sign-in pages lead home. */}
        <Route path="/login" element={isSovereign() ? <Navigate to="/" replace /> : <LoginPage />} />
        <Route path="/about" element={<WalletGuide initialTab="why" />} />
        <Route path="/auth/callback" element={isSovereign() ? <Navigate to="/" replace /> : <AuthCallback />} />
        <Route
          path="/verify"
          element={
            <Suspense fallback={Pending}>
              <VerifyProofScreen />
            </Suspense>
          }
        />
        <Route
          path="/join"
          element={
            <Suspense fallback={Pending}>
              <JoinScreen />
            </Suspense>
          }
        />
        <Route
          path="/*"
          element={
            <AuthGate>
              <Suspense fallback={Pending}>
                <WalletProvider>
                  <Routes>
                    <Route path="/" element={<HomeScreen />} />
                    <Route path="/settings" element={<SettingsScreen />} />
                    <Route path="/inbox" element={<InboxScreen />} />
                    <Route path="/vaults" element={<MyVaultsScreen />} />
                    <Route path="/proof" element={<ShowProofScreen />} />
                    <Route path="/proof/view" element={<ViewProofScreen />} />
                    <Route path="/entry/:digest" element={<JournalDetail />} />
                    <Route path="/sign" element={<SignApprovalScreen />} />
                    <Route path="/capture" element={<CaptureScreen />} />
                    <Route path="/arena" element={<Navigate to="/?tab=arena" replace />} />
                  </Routes>
                </WalletProvider>
              </Suspense>
            </AuthGate>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
