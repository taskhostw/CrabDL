import { MainLayout } from "@/components/layout/MainLayout";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { useClipboard } from "@/hooks/useClipboard";

function AppShell() {
  useClipboard();
  return <MainLayout />;
}

function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}

export default App;
