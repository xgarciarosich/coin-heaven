import {
  CircleDashed,
  Baby,
  Banknote,
  BookOpen,
  Briefcase,
  Bus,
  Car,
  Coffee,
  CreditCard,
  Dumbbell,
  Gift,
  GraduationCap,
  HandCoins,
  Heart,
  HeartPulse,
  Home,
  Landmark,
  Lightbulb,
  PawPrint,
  PiggyBank,
  Plane,
  Receipt,
  Repeat,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  TrendingUp,
  Utensils,
  Wifi,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The icons a category can wear. The key is what is stored; the words are
 * what a category name is matched against when it has no icon of its own, in
 * both languages the app speaks, so "Supermercado" and "Groceries" both get a
 * cart without anyone choosing it.
 */
export const CATEGORY_ICONS: readonly { key: string; Icon: LucideIcon; words: readonly string[] }[] = [
  { key: "salary", Icon: Banknote, words: ["salary", "payroll", "wage", "nomina", "nómina", "sueldo", "salario"] },
  { key: "income", Icon: HandCoins, words: ["income", "bonus", "freelance", "ingreso", "extra", "refund", "devolución"] },
  { key: "invest", Icon: TrendingUp, words: ["invest", "dividend", "broker", "inversi", "dividendo", "bolsa"] },
  { key: "savings", Icon: PiggyBank, words: ["saving", "ahorro"] },
  { key: "bank", Icon: Landmark, words: ["bank", "fee", "interest", "tax", "banco", "comisi", "interés", "impuesto", "hacienda"] },
  { key: "transfer", Icon: Repeat, words: ["transfer", "traspaso", "transferencia", "movement", "flow"] },
  { key: "card", Icon: CreditCard, words: ["card", "credit", "loan", "tarjeta", "préstamo", "prestamo", "debt", "deuda"] },
  { key: "home", Icon: Home, words: ["home", "housing", "rent", "mortgage", "vivienda", "alquiler", "hipoteca", "casa", "hogar", "comunidad"] },
  { key: "utilities", Icon: Lightbulb, words: ["utilit", "electric", "energy", "water", "gas", "luz", "agua", "suministro", "energía"] },
  { key: "internet", Icon: Wifi, words: ["internet", "fibre", "fiber", "fibra"] },
  { key: "phone", Icon: Smartphone, words: ["phone", "mobile", "teléfono", "telefono", "móvil", "movil"] },
  { key: "groceries", Icon: ShoppingCart, words: ["grocer", "food", "supermarket", "supermercado", "comida", "alimenta", "compra"] },
  { key: "dining", Icon: Utensils, words: ["dining", "restaurant", "eating", "restaurante", "cena", "comer"] },
  { key: "coffee", Icon: Coffee, words: ["coffee", "café", "cafe", "bar"] },
  { key: "shopping", Icon: ShoppingBag, words: ["shopping", "shop", "compras", "tienda", "amazon"] },
  { key: "clothes", Icon: Shirt, words: ["cloth", "fashion", "ropa", "moda"] },
  { key: "car", Icon: Car, words: ["car", "fuel", "petrol", "parking", "coche", "gasolina", "aparcamiento", "vehicle", "vehículo"] },
  { key: "transport", Icon: Bus, words: ["transport", "bus", "train", "metro", "taxi", "uber", "tren", "transporte"] },
  { key: "travel", Icon: Plane, words: ["travel", "holiday", "flight", "hotel", "trip", "viaje", "vacacion", "vuelo", "leisure", "ocio"] },
  { key: "health", Icon: HeartPulse, words: ["health", "doctor", "pharmac", "medical", "salud", "farmacia", "médico", "medico", "dental"] },
  { key: "fitness", Icon: Dumbbell, words: ["gym", "fitness", "sport", "gimnasio", "deporte"] },
  { key: "education", Icon: GraduationCap, words: ["education", "school", "course", "tuition", "educación", "educacion", "colegio", "curso", "universidad"] },
  { key: "books", Icon: BookOpen, words: ["book", "libro"] },
  { key: "kids", Icon: Baby, words: ["kid", "child", "baby", "niño", "nino", "hijo", "bebé", "guardería"] },
  { key: "pets", Icon: PawPrint, words: ["pet", "dog", "cat", "vet", "mascota", "perro", "gato"] },
  { key: "gifts", Icon: Gift, words: ["gift", "present", "regalo", "donation", "donación", "charity"] },
  { key: "subscriptions", Icon: Receipt, words: ["subscription", "suscripci", "bill", "recibo", "factura"] },
  { key: "insurance", Icon: Heart, words: ["insurance", "seguro"] },
  { key: "work", Icon: Briefcase, words: ["work", "business", "office", "trabajo", "negocio", "autónomo", "autonomo"] },
  { key: "repairs", Icon: Wrench, words: ["repair", "maintenance", "reparaci", "mantenimiento", "obra"] },
  { key: "other", Icon: Sparkles, words: [] },
];

const BY_KEY = new Map(CATEGORY_ICONS.map((i) => [i.key, i.Icon]));

const fold = (s: string) => s.toLowerCase();

/** The icon a category shows: its own, else one guessed from its name. */
export function iconFor(name: string | null | undefined, icon?: string | null | undefined): LucideIcon {
  if (icon) {
    const own = BY_KEY.get(icon);
    if (own) return own;
  }
  if (name) {
    // Whole words, or the start of a word for keys of four letters or more:
    // "Gastos" is not gas, and "Groceries" still finds "grocer".
    const words = fold(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const hit = (w: string) => words.some((x) => x === w || (w.length >= 4 && x.startsWith(w)));
    for (const entry of CATEGORY_ICONS) {
      if (entry.words.some(hit)) return entry.Icon;
    }
  }
  return Sparkles;
}

/** A category's icon on a soft disc of its colour. */
export function CategoryBadge({
  name,
  icon,
  color,
  size = "md",
  className,
}: {
  name: string | null | undefined;
  icon?: string | null | undefined;
  color: string | null | undefined;
  size?: "sm" | "md";
  className?: string | undefined;
}) {
  // No category at all reads as an empty slot, not as "Other".
  const Icon = name == null && !icon ? CircleDashed : iconFor(name, icon);
  const tint = color ?? "var(--ink-3)";
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full", size === "md" ? "size-8" : "size-6", className)}
      style={{ background: `color-mix(in srgb, ${tint} 16%, transparent)`, color: tint }}
    >
      <Icon className={size === "md" ? "size-4" : "size-3"} strokeWidth={1.75} />
    </span>
  );
}
