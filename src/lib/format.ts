export const fmtMoney = (n: number) => `NT$ ${Math.round(n).toLocaleString('zh-TW')}`;
export const fmtWeight = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${Math.round(g)} g`);
