import React from "react";
import {
  Apple,
  Beef,
  Carrot,
  Coffee,
  Cookie,
  Croissant,
  CupSoda,
  Egg,
  Fish,
  Milk,
  PawPrint,
  ShoppingBasket,
  SprayCan,
  Wheat,
  type LucideIcon,
} from "lucide-react";

const TINT = {
  green: "bg-emerald-100 text-emerald-700",
  orange: "bg-rose-100 text-rose-700",
  blue: "bg-blue-100 text-blue-700",
  yellow: "bg-amber-100 text-slate-900",
  gray: "bg-slate-100 text-slate-500",
} as const;

type Look = { icon: LucideIcon; tint: keyof typeof TINT };

/** First match wins, so compound names ("leite de coco") go before plain ones. */
const LOOKS: [RegExp, Look][] = [
  [/\b(racao|petisco|areia)/, { icon: PawPrint, tint: "gray" }],
  [
    /\b(detergente|sabao|sabonete|amaciante|desinfetante|agua sanitaria|alvejante|shampoo|condicionador|papel|esponja|limpa|creme dental|pasta de dente|desodorante|fralda)/,
    { icon: SprayCan, tint: "blue" },
  ],
  [/\b(ovo|ovos)\b/, { icon: Egg, tint: "yellow" }],
  [
    /\b(peixe|tilapia|salmao|atum|sardinha|camarao|bacalhau)/,
    { icon: Fish, tint: "blue" },
  ],
  [
    /\b(carne|frango|picanha|alcatra|patinho|acem|costela|linguica|bacon|presunto|salsicha|bife|file|porco|peito)/,
    { icon: Beef, tint: "orange" },
  ],
  [/\b(cafe|cha|capuccino|cappuccino)\b/, { icon: Coffee, tint: "orange" }],
  [
    /\b(refrigerante|suco|agua|cerveja|vinho|coca|guarana|energetico)/,
    { icon: CupSoda, tint: "blue" },
  ],
  [
    /\b(leites?|queijo|iogurte|requeijao|manteiga|margarina|creme de leite|mussarela)/,
    { icon: Milk, tint: "blue" },
  ],
  [/\b(pao|paes|bolo|torrada|bisnaga)\b/, { icon: Croissant, tint: "yellow" }],
  [
    /\b(biscoito|bolacha|chocolate|doce|sorvete|salgadinho)/,
    { icon: Cookie, tint: "orange" },
  ],
  [
    /\b(arroz|feijao|macarrao|farinha|aveia|trigo|fuba|acucar|sal|granola|lentilha|milho)\b/,
    { icon: Wheat, tint: "yellow" },
  ],
  [
    /\b(maca|macas|banana|laranja|limao|uva|mamao|manga|abacaxi|melancia|melao|morango|pera|abacate)/,
    { icon: Apple, tint: "green" },
  ],
  [
    /\b(tomate|cebola|batata|cenoura|alface|alho|couve|brocolis|pepino|pimentao|abobora|abobrinha|repolho|mandioca)/,
    { icon: Carrot, tint: "green" },
  ],
];

export function lookForProduct(name: string): Look {
  const plain = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return (
    LOOKS.find(([pattern]) => pattern.test(plain))?.[1] ?? {
      icon: ShoppingBasket,
      tint: "gray",
    }
  );
}

/** Decorative: helps spot an item in a long list. The name carries the meaning. */
export function ProductTile({ name }: { name: string }) {
  const { icon: Icon, tint } = lookForProduct(name);
  return (
    <span className={`tile ${TINT[tint]}`} aria-hidden="true">
      <Icon className="h-5.5 w-5.5" />
    </span>
  );
}
