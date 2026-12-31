import { useEffect } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ChatApp } from './components/ChatApp';
import { ProfileSetupView } from './components/ProfileSetupView';
import { SignInView } from './components/SignInView';
import { VerifyEmailView } from './components/VerifyEmailView';
import { AuthProvider, useAuth } from './contexts/AuthContext';

function AppShell() {
  const { authReady, user, needsEmailVerification, needsProfileSetup } = useAuth();

  if (!authReady) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-[#f0f2f5] text-[#111b21] dark:bg-[#111b21] dark:text-[#e9edef]">
        <img src="./icon.svg" alt="WhatsApp Me" className="h-14 w-14 rounded-2xl" />
        <div className="mt-5 h-1 w-40 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-[#008069] dark:bg-[#00a884]" />
        </div>
      </div>
    );
  }

  if (!user) return <SignInView />;
  if (needsEmailVerification) return <VerifyEmailView />;
  if (needsProfileSetup) return <ProfileSetupView />;
  return <ChatApp key={user.uid} />;
}

export default function App() {
  useEffect(() => {
    document.getElementById('root')?.setAttribute('data-booted', '1');
  }, []);

  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
