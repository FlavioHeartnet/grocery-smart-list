import React from "react";
import { formatBRL } from "@/lib/normalization";

interface PriceProps {
  value: number;
  className?: string;
}

/**
 * Shelf-label price: small "R$", large reais, small cents. Assistive tech and
 * text search get the plain "R$ 12,90" instead of the split digits.
 */
export function Price({ value, className = "" }: PriceProps) {
  const full = formatBRL(value);
  const [whole, cents = "00"] = full.replace(/^(-?)R\$\s*/, "$1").split(",");

  return (
    <span className={`price ${className}`}>
      <span className="sr-only">{full}</span>
      <span aria-hidden="true" className="contents">
        <span className="price-symbol">R$</span>
        <span>{whole}</span>
        <span className="price-cents">,{cents}</span>
      </span>
    </span>
  );
}
