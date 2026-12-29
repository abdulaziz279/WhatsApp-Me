import { ErrorBoundary } from './components/ErrorBoundary';
import { ChatApp } from './components/ChatApp';
import { SignInView } from './components/SignInView';
import { AuthProvider, useAuth } from './contexts/AuthContext';

function AppShell() {
  const { authReady, user } = useAuth();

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

  return user ? <ChatApp key={user.uid} /> : <SignInView />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
