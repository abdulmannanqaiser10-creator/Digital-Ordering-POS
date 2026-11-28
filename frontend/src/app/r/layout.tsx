import "../menu-theme.css";

export default function RestaurantMenuLayout({ children }: { children: React.ReactNode }) {
  return <div className="menu-theme min-h-screen">{children}</div>;
}
