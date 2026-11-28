const q = "auto=format&fit=crop&q=60";

export const COFFEE = {
  hero: `https://images.unsplash.com/photo-1631452180519-c014fe946bc7?${q}&w=1400`,
  interior: `https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?${q}&w=1600`,
  latte: `https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?${q}&w=1200`,
  cappuccino: `https://images.unsplash.com/photo-1572442388796-11668a67e53d?${q}&w=900`,
  beans: `https://images.unsplash.com/photo-1447933601403-0c6688de566e?${q}&w=900`,
  fallback: `https://images.unsplash.com/photo-1511920170033-f8396924c348?${q}&w=800`,
} as const;
