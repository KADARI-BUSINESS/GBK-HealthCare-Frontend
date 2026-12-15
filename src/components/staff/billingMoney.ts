const currency = new Intl.NumberFormat("en-IN", {style:"currency",currency:"INR",minimumFractionDigits:2,maximumFractionDigits:2});
export const money = (amount: number) => Number.isFinite(amount) ? currency.format(amount) : "Unavailable";
