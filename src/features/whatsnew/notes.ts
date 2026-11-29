/**
 * What each version brought, in the words someone using the app would use.
 * Shipped inside the app so it reads offline; shown once after an update.
 */
export interface Release {
  version: string;
  en: readonly string[];
  es: readonly string[];
}

export const RELEASES: readonly Release[] = [
  {
    version: "1.8.0",
    en: [
      "Your year: a full-screen look back at the year, card by card, with a one-page picture of it to save. Open it with “Your 2026” beside the year on the Cash flow overview.",
      "Compare: any month against another, a year against another, or this year so far against the same stretch of last year. Each amount opens the transactions behind it.",
      "Choosing a category now shows each one's icon and colour, with search and your recent choices first.",
      "Many small fixes: amounts always grouped (€7.172, not €7172), placeholders while figures load, a tighter transaction list, clearer chart dates.",
      "The cash flow Sankey is gone; the overview is back to the table and charts.",
    ],
    es: [
      "Tu año: un repaso del año a pantalla completa, tarjeta a tarjeta, con una imagen de una página para guardar. Se abre con «Tu 2026», junto al año en el resumen de Cash flow.",
      "Comparar: un mes frente a otro, un año frente a otro, o lo que va de año frente al mismo tramo del año pasado. Cada importe abre los movimientos que hay detrás.",
      "Al elegir una categoría se ven su icono y su color, con búsqueda y tus elecciones recientes primero.",
      "Muchos arreglos pequeños: importes siempre agrupados (€7.172, no €7172), marcadores mientras cargan las cifras, una lista de movimientos más compacta, fechas más claras en los gráficos.",
      "Desaparece el diagrama Sankey; el resumen vuelve a la tabla y los gráficos.",
    ],
  },
  {
    version: "1.7.0",
    en: [
      "Goals in Net worth: a target, a date if you want one, and the accounts that hold the money. The same money cannot count for two goals.",
      "An Opportunity can become a goal: “Save for this deposit”.",
      "A monthly review in the transaction manager lists what is left to tidy, each with a link to where it is done.",
      "This panel, after each update.",
    ],
    es: [
      "Metas en Patrimonio: un objetivo, una fecha si quieres y las cuentas que guardan el dinero. El mismo dinero no cuenta para dos metas.",
      "Una oportunidad puede convertirse en meta: «Ahorrar para esta entrada».",
      "Un repaso mensual en el gestor de movimientos con lo que queda por ordenar, cada cosa con un enlace a donde se hace.",
      "Este panel, después de cada actualización.",
    ],
  },
  {
    version: "1.6.0",
    en: [
      "“Worth a look” on the Cash flow overview: categories running high, subscriptions that went up, budgets heading over, your savings rate moving, cash sitting idle. Every number is worked out on your machine.",
      "“Got it” hides a note until its numbers change.",
      "Recurring payments show when their price went up or down.",
    ],
    es: [
      "«Merece un vistazo» en el resumen de Flujo de caja: categorías disparadas, suscripciones que suben, presupuestos que se pasan, tu tasa de ahorro y liquidez parada. Todas las cifras se calculan en tu ordenador.",
      "«Entendido» oculta una nota hasta que cambian sus cifras.",
      "Los pagos recurrentes muestran cuándo subió o bajó su precio.",
    ],
  },
  {
    version: "1.5.0",
    en: [
      "Categories have icons, picked for you from their name and easy to change.",
      "Net worth opens on the figure, how it moved, and bars of what you own and owe.",
      "A flow chart of where the money came from and went, and a cleaner spending donut.",
    ],
    es: [
      "Las categorías tienen iconos, elegidos por su nombre y fáciles de cambiar.",
      "Patrimonio abre con la cifra, cómo ha cambiado y barras de lo que tienes y lo que debes.",
      "Un gráfico de flujo de dónde vino el dinero y a dónde fue, y un anillo de gastos más claro.",
    ],
  },
  {
    version: "1.4.0",
    en: [
      "A new transaction manager: totals on top, one search box, grouped by day, details in a side panel.",
      "Add transactions by hand, split one across categories, and tag what cuts across them.",
      "“Upcoming” lists the recurring payments due in the next weeks.",
    ],
    es: [
      "Un nuevo gestor de movimientos: totales arriba, una sola búsqueda, agrupado por día y detalles en un panel lateral.",
      "Añade movimientos a mano, reparte uno entre categorías y etiqueta lo que las cruza.",
      "«Próximos» lista los pagos recurrentes de las próximas semanas.",
    ],
  },
];

/** Compare "1.10.0" and "1.9.2" as versions, not as text. */
export function newer(a: string, b: string): boolean {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}
