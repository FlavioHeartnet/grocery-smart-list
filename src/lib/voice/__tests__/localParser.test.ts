import { describe, expect, it } from "vitest";
import { parsePortugueseUtterance } from "@/lib/voice/localParser";

describe("parsePortugueseUtterance", () => {
  it('parses "dois leites condensados Moça 6 e 50 cada" and matches existing product canonicalKey', () => {
    const result = parsePortugueseUtterance(
      "dois leites condensados Moça 6 e 50 cada",
      [
        { canonicalKey: "leite-condensado", canonicalName: "Leite Condensado" },
        { canonicalKey: "arroz", canonicalName: "Arroz" },
      ]
    );

    expect(result.quantity).toBe(2);
    expect(result.unit).toBe("un");
    expect(result.unitPrice).toBe(6.5);
    expect(result.totalPrice).toBe(13);
    expect(result.normalizedUnit).toBe("un");
    expect(result.normalizedUnitPrice).toBe(6.5);
    expect(result.canonicalKey).toBe("leite-condensado");
    expect(result.canonicalName).toBe("Leite Condensado");
    expect(result.rawTranscript).toBe("dois leites condensados Moça 6 e 50 cada");
  });

  it('parses "arroz 5 quilos 28 reais" with weight unit and normalized price per kg', () => {
    const result = parsePortugueseUtterance("arroz 5 quilos 28 reais");

    expect(result.quantity).toBe(5);
    expect(result.unit).toBe("kg");
    expect(result.totalPrice).toBe(28);
    expect(result.unitPrice).toBe(5.6);
    expect(result.normalizedUnit).toBe("kg");
    expect(result.normalizedUnitPrice).toBe(5.6);
    expect(result.canonicalKey).toBe("arroz");
  });

  it('parses "meio quilo de queijo mussarela 22 reais" with fractional weight', () => {
    const result = parsePortugueseUtterance(
      "meio quilo de queijo mussarela 22 reais"
    );

    expect(result.quantity).toBe(0.5);
    expect(result.unit).toBe("kg");
    expect(result.totalPrice).toBe(22);
    expect(result.normalizedUnit).toBe("kg");
    expect(result.normalizedUnitPrice).toBe(44);
    expect(result.canonicalKey).toBe("queijo-mussarela");
  });

  it('parses "3 pacotes de macarrão por 18 reais" with total price via "por"', () => {
    const result = parsePortugueseUtterance(
      "3 pacotes de macarrão por 18 reais"
    );

    expect(result.quantity).toBe(3);
    expect(result.unit).toBe("pct");
    expect(result.unitPrice).toBe(6);
    expect(result.totalPrice).toBe(18);
    expect(result.normalizedUnit).toBe("un");
    expect(result.normalizedUnitPrice).toBe(6);
    expect(result.canonicalKey).toBe("macarrao");
  });

  it('parses "café 15,90" with decimal comma currency', () => {
    const result = parsePortugueseUtterance("café 15,90");

    expect(result.quantity).toBe(1);
    expect(result.unit).toBe("un");
    expect(result.unitPrice).toBe(15.9);
    expect(result.totalPrice).toBe(15.9);
    expect(result.normalizedUnit).toBe("un");
    expect(result.normalizedUnitPrice).toBe(15.9);
    expect(result.canonicalKey).toBe("cafe");
  });

  it('parses "detergente Ypê" when no price is spoken and extracts brand', () => {
    const result = parsePortugueseUtterance("detergente Ypê");

    expect(result.quantity).toBe(1);
    expect(result.unit).toBe("un");
    expect(result.unitPrice).toBe(0);
    expect(result.totalPrice).toBe(0);
    expect(result.normalizedUnitPrice).toBe(0);
    expect(result.name).toBe("Detergente");
    expect(result.brand).toBe("Ypê");
    expect(result.canonicalKey).toBe("detergente");
  });

  it('parses grams and normalizes to R$/kg ("500g de carne moída 19,50")', () => {
    const result = parsePortugueseUtterance("500g de carne moída 19,50");

    expect(result.quantity).toBe(500);
    expect(result.unit).toBe("g");
    expect(result.totalPrice).toBe(19.5);
    expect(result.normalizedUnit).toBe("kg");
    expect(result.normalizedUnitPrice).toBe(39);
    expect(result.canonicalKey).toBe("carne-moida");
  });

  it('parses liters with "cada" ("2 litros de leite integral 5,50 cada")', () => {
    const result = parsePortugueseUtterance(
      "2 litros de leite integral 5,50 cada"
    );

    expect(result.quantity).toBe(2);
    expect(result.unit).toBe("l");
    expect(result.unitPrice).toBe(5.5);
    expect(result.totalPrice).toBe(11);
    expect(result.normalizedUnit).toBe("l");
    expect(result.normalizedUnitPrice).toBe(5.5);
  });

  it('parses abbreviated per-unit suffix ("carne 2 kg 40 reais o kg")', () => {
    const result = parsePortugueseUtterance("carne 2 kg 40 reais o kg");

    expect(result.quantity).toBe(2);
    expect(result.unit).toBe("kg");
    expect(result.unitPrice).toBe(40);
    expect(result.totalPrice).toBe(80);
    expect(result.normalizedUnit).toBe("kg");
    expect(result.normalizedUnitPrice).toBe(40);
    expect(result.canonicalKey).toBe("carne");
  });

  it('preserves accented brand "Moça" intact in "2 leites condensados Moça 6 e 50 cada"', () => {
    const result = parsePortugueseUtterance(
      "2 leites condensados Moça 6 e 50 cada",
      [{ canonicalKey: "leite-condensado", canonicalName: "Leite Condensado" }]
    );

    expect(result.quantity).toBe(2);
    expect(result.unitPrice).toBe(6.5);
    expect(result.totalPrice).toBe(13);
    expect(result.name).toBe("Leite Condensado");
    expect(result.brand).toBe("Moça");
    expect(result.canonicalKey).toBe("leite-condensado");
  });

  it('parses spoken price words, packaging prefix, and brand ("lata de leite condensado Italak três unidades quatro e cinquenta cada unidade")', () => {
    const result = parsePortugueseUtterance(
      "lata de leite condensado Italak três unidades quatro e cinquenta cada unidade"
    );

    expect(result.name).toBe("Leite Condensado");
    expect(result.canonicalName).toBe("Leite Condensado");
    expect(result.canonicalKey).toBe("leite-condensado");
    expect(result.brand).toBe("Italac");
    expect(result.quantity).toBe(3);
    expect(result.unit).toBe("un");
    expect(result.unitPrice).toBe(4.5);
    expect(result.totalPrice).toBe(13.5);
    expect(result.normalizedUnit).toBe("un");
    expect(result.normalizedUnitPrice).toBe(4.5);
  });

  it('parses compound spoken reais ("pacote de arroz Camil vinte e oito reais")', () => {
    const result = parsePortugueseUtterance(
      "pacote de arroz Camil vinte e oito reais"
    );

    expect(result.name).toBe("Arroz");
    expect(result.brand).toBe("Camil");
    expect(result.quantity).toBe(1);
    expect(result.unitPrice).toBe(28);
    expect(result.totalPrice).toBe(28);
  });

  it('parses explicit "marca" keyword with compound spoken weight & price', () => {
    const result = parsePortugueseUtterance(
      "sabão em pó marca Omo dois quilos trinta e cinco reais"
    );

    expect(result.name).toBe("Sabão em Pó");
    expect(result.brand).toBe("Omo");
    expect(result.quantity).toBe(2);
    expect(result.unit).toBe("kg");
    expect(result.totalPrice).toBe(35);
    expect(result.normalizedUnit).toBe("kg");
    expect(result.normalizedUnitPrice).toBe(17.5);
  });

  it('parses bare-integer trailing price ("banana 7" and "banana sete")', () => {
    const numeric = parsePortugueseUtterance("banana 7");
    expect(numeric.name).toBe("Banana");
    expect(numeric.quantity).toBe(1);
    expect(numeric.unitPrice).toBe(7);
    expect(numeric.totalPrice).toBe(7);

    const spoken = parsePortugueseUtterance("banana sete");
    expect(spoken.name).toBe("Banana");
    expect(spoken.quantity).toBe(1);
    expect(spoken.unitPrice).toBe(7);
    expect(spoken.totalPrice).toBe(7);

    const multiQty = parsePortugueseUtterance("2 bananas 7");
    expect(multiQty.quantity).toBe(2);
    expect(multiQty.totalPrice).toBe(7);
    expect(multiQty.unitPrice).toBe(3.5);
  });

  it('does not treat product grade qualifiers like "arroz tipo 1" as a price', () => {
    const result = parsePortugueseUtterance("arroz tipo 1");
    expect(result.name).toBe("Arroz Tipo 1");
    expect(result.unitPrice).toBe(0);
    expect(result.totalPrice).toBe(0);
  });

  it('extracts brand "3 Corações" without confusing "3" with quantity or price', () => {
    const withPrice = parsePortugueseUtterance("café 3 corações 18,90");
    expect(withPrice.name).toBe("Café");
    expect(withPrice.brand).toBe("3 Corações");
    expect(withPrice.quantity).toBe(1);
    expect(withPrice.unitPrice).toBe(18.9);
    expect(withPrice.totalPrice).toBe(18.9);

    const brandFirst = parsePortugueseUtterance("3 corações café 18,90");
    expect(brandFirst.name).toBe("Café");
    expect(brandFirst.brand).toBe("3 Corações");
    expect(brandFirst.quantity).toBe(1);
    expect(brandFirst.unitPrice).toBe(18.9);

    const spokenBare = parsePortugueseUtterance("café três corações 18");
    expect(spokenBare.name).toBe("Café");
    expect(spokenBare.brand).toBe("3 Corações");
    expect(spokenBare.quantity).toBe(1);
    expect(spokenBare.unitPrice).toBe(18);
    expect(spokenBare.totalPrice).toBe(18);

    const noPrice = parsePortugueseUtterance("café 3 corações");
    expect(noPrice.name).toBe("Café");
    expect(noPrice.brand).toBe("3 Corações");
    expect(noPrice.quantity).toBe(1);
    expect(noPrice.unitPrice).toBe(0);
    expect(noPrice.totalPrice).toBe(0);
  });
});
