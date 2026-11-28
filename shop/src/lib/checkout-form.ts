/**
 * Purchase form configured by the merchant. The POS backend
 * (syncro-pos/backend/src/modules/storefront/checkout-form.ts) owns the
 * definition and always returns it normalized; this is the same shape.
 */
export type CheckoutFieldType = "text" | "tel" | "email" | "textarea" | "number" | "select" | "checkbox" | "yesno";

export type CheckoutField = {
  id: string;
  builtin?: "name" | "phone" | "email" | "address" | "city" | "reference" | "notes";
  type: CheckoutFieldType;
  label: string;
  placeholder?: string;
  help?: string;
  enabled: boolean;
  required: boolean;
  options?: string[];
};

export type CheckoutFormConfig = {
  version: 1;
  mode: "embedded" | "modal";
  title: string;
  subtitle: string;
  buttonLabel: string;
  buttonColor: string | null;
  stickyMobileButton: boolean;
  submitLabel: string;
  showQuantity: boolean;
  showSummary: boolean;
  successMessage: string;
  whatsappAfterOrder: boolean;
  buttonAnimation: "none" | "pulse" | "shake" | "bounce" | "shine" | "glow" | "wiggle";
  buttonStyle: "solid" | "gradient";
  buttonSize: "md" | "lg";
  buttonIcon: "zap" | "cart" | "bag" | "none";
  buttonSubtext: string;
  urgencyText: string;
  fields: CheckoutField[];
};

export type CheckoutDelivery = {
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  deliveryCostMode: "FIXED" | "TO_AGREE";
  deliveryCost: number;
  freeDeliveryFrom: number | null;
  minOrderAmount: number;
  deliveryTime: string | null;
  address: string | null;
};

export type PublicCheckout = { form: CheckoutFormConfig; delivery: CheckoutDelivery };

export type CheckoutLine = {
  productId: string;
  variantId?: string;
  name: string;
  variantName?: string;
  image?: string;
  price: number;
  quantity: number;
  isWeighable?: boolean;
};

export type OrderResult = {
  code: string;
  status: string;
  subtotal: number;
  deliveryCost: number;
  total: number;
  deliveryMethod: "PICKUP" | "DELIVERY";
  storeName: string;
  storeWhatsapp: string | null;
  successMessage: string;
  whatsappAfterOrder: boolean;
  items: { productName: string; variantName: string | null; quantity: number; price: number; subtotal: number }[];
};

export function deliveryCostFor(delivery: CheckoutDelivery, subtotal: number, method: "PICKUP" | "DELIVERY") {
  if (method !== "DELIVERY" || delivery.deliveryCostMode !== "FIXED") return 0;
  if (delivery.freeDeliveryFrom && subtotal >= delivery.freeDeliveryFrom) return 0;
  return delivery.deliveryCost;
}
