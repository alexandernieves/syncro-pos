export function formatUSD(value: number) {
  return `$${value.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatBs(valueUsd: number, exchangeRate: number) {
  return `Bs ${(valueUsd * exchangeRate).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Quantity with its unit: "2 und" or "1,5 kg". */
export function formatQuantity(quantity: number, isWeighable: boolean) {
  return isWeighable
    ? `${quantity.toLocaleString("es-VE", { maximumFractionDigits: 2 })} kg`
    : `${quantity} und`;
}

/** wa.me link with an optional pre-filled message. */
export function whatsappLink(phone: string, message?: string) {
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}
