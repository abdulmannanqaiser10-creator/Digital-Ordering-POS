import "../menu-theme.css";

export default function LexLayout({ children }: { children: React.ReactNode }) {
  return <div className="menu-theme min-h-screen">{children}</div>;
}
