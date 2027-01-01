import { describe, expect, it } from "vitest";
import type { ShoppingItem } from "@/types/grocery";
import {
  buildReceiptReconciliationSummary,
  reconcileReceipt,
  type ReceiptOcrInput,
} from "../reconcile";
import { compressReceiptImage } from "../imageCompress";

function makeListItem(
  overrides: Partial<ShoppingItem> & {
    id: string;
    name: string;
    quantity: number;
    unit: ShoppingItem["unit"];
    unitPrice: number;
    totalPrice: number;
  }
): ShoppingItem {
  return {
    canonicalKey: overrides.name.toLowerCase().replace(/\s+/g, "-"),
    canonicalName: overrides.name,
    normalizedUnitPrice: overrides.unitPrice,
    normalizedUnit:
      overrides.unit === "kg" || overrides.unit === "g"
        ? "kg"
        : overrides.unit === "l" || overrides.unit === "ml"
          ? "l"
          : "un",
    inputMethod: "manual",
    createdBy: "user-1",
    createdAt: "2026-03-01T10:00:00.000Z",
    updatedAt: "2026-03-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("reconcileReceipt", () => {
  it("matches exact items with zero discrepancies and matched status", () => {
    const listItems: ShoppingItem[] = [
      makeListItem({
        id: "item-1",
        name: "Arroz Branco",
        brand: "Tio João",
        quantity: 1,
        unit: "pct",
        unitPrice: 28.9,
        totalPrice: 28.9,
      }),
      makeListItem({
        id: "item-2",
        name: "Feijão Carioca",
        brand: "Camil",
        quantity: 2,
        unit: "kg",
        unitPrice: 8.5,
        totalPrice: 17.0,
      }),
    ];

    const receipt: ReceiptOcrInput = {
      supermarketName: "Supermercado Extra",
      date: "2026-03-01",
      items: [
        {
          name: "ARROZ BRANCO TIO JOAO",
          brand: "Tio João",
          quantity: 1,
          unit: "pct",
          unitPrice: 28.9,
          totalPrice: 28.9,
        },
        {
          name: "FEIJAO CARIOCA CAMIL",
          brand: "Camil",
          quantity: 2,
          unit: "kg",
          unitPrice: 8.5,
          totalPrice: 17.0,
        },
      ],
      receiptTotal: 45.9,
    };

    const report = reconcileReceipt(listItems, receipt);

    expect(report.matchedCount).toBe(2);
    expect(report.discrepancyCount).toBe(0);
    expect(report.missingInListCount).toBe(0);
    expect(report.missingInReceiptCount).toBe(0);
    expect(report.listTotal).toBe(45.9);
    expect(report.receiptTotal).toBe(45.9);
    expect(report.delta).toBe(0);
    expect(report.rows).toHaveLength(2);
    expect(report.rows.every((row) => row.status === "matched")).toBe(true);
    expect(report.rows.every((row) => row.priceDelta === 0)).toBe(true);
  });

  it("matches abbreviated Brazilian receipt names with accents and brands", () => {
    const listItems: ShoppingItem[] = [
      makeListItem({
        id: "item-cond",
        name: "Leite Condensado",
        canonicalName: "Leite Condensado",
        brand: "Moça",
        quantity: 2,
        unit: "un",
        unitPrice: 7.49,
        totalPrice: 14.98,
      }),
      makeListItem({
        id: "item-muss",
        name: "Queijo Mussarela",
        canonicalName: "Queijo Mussarela",
        quantity: 0.4,
        unit: "kg",
        unitPrice: 45.0,
        totalPrice: 18.0,
      }),
      makeListItem({
        id: "item-leite",
        name: "Leite Integral",
        canonicalName: "Leite Integral",
        quantity: 3,
        unit: "l",
        unitPrice: 5.5,
        totalPrice: 16.5,
      }),
    ];

    const receipt: ReceiptOcrInput = {
      supermarketName: "Carrefour",
      items: [
        {
          name: "LEITE COND MOCA",
          quantity: 2,
          unit: "un",
          unitPrice: 7.49,
          totalPrice: 14.98,
        },
        {
          name: "QJO MUSS FATIADO",
          quantity: 0.4,
          unit: "kg",
          unitPrice: 45.0,
          totalPrice: 18.0,
        },
        {
          name: "LEITE INTEG UHT",
          quantity: 3,
          unit: "l",
          unitPrice: 5.5,
          totalPrice: 16.5,
        },
      ],
      receiptTotal: 49.48,
    };

    const report = reconcileReceipt(listItems, receipt);

    expect(report.matchedCount).toBe(3);
    expect(report.discrepancyCount).toBe(0);
    expect(report.rows.every((row) => row.status === "matched")).toBe(true);

    const condRow = report.rows.find((r) => r.listItem?.id === "item-cond");
    expect(condRow?.receiptItem?.name).toBe("LEITE COND MOCA");
    expect(condRow?.similarityScore).toBeGreaterThan(0.7);
  });

  it("normalizes compatible mass (g <-> kg) and volume (ml <-> l) units before comparing quantities", () => {
    const listItems: ShoppingItem[] = [
      makeListItem({
        id: "item-queijo",
        name: "Queijo Prato",
        quantity: 500,
        unit: "g",
        unitPrice: 0.05,
        totalPrice: 25.0,
      }),
      makeListItem({
        id: "item-suco",
        name: "Suco de Laranja",
        quantity: 1500,
        unit: "ml",
        unitPrice: 0.008,
        totalPrice: 12.0,
      }),
    ];

    const receipt: ReceiptOcrInput = {
      items: [
        {
          name: "QUEIJO PRATO",
          quantity: 0.5,
          unit: "kg",
          unitPrice: 50.0,
          totalPrice: 25.0,
        },
        {
          name: "SUCO LARANJA",
          quantity: 1.5,
          unit: "l",
          unitPrice: 8.0,
          totalPrice: 12.0,
        },
      ],
      receiptTotal: 37.0,
    };

    const report = reconcileReceipt(listItems, receipt);

    expect(report.matchedCount).toBe(2);
    expect(report.discrepancyCount).toBe(0);
    expect(report.rows[0].status).toBe("matched");
    expect(report.rows[0].qtyDelta).toBe(0);
    expect(report.rows[1].status).toBe("matched");
    expect(report.rows[1].qtyDelta).toBe(0);
  });

  it("detects price discrepancies with accurate priceDelta", () => {
    const listItems: ShoppingItem[] = [
      makeListItem({
        id: "item-cafe",
        name: "Café Torrado e Moído",
        brand: "Pilão",
        quantity: 1,
        unit: "pct",
        unitPrice: 18.5,
        totalPrice: 18.5,
      }),
    ];

    const receipt: ReceiptOcrInput = {
      items: [
        {
          name: "CAFE PILAO 500G",
          quantity: 1,
          unit: "pct",
          unitPrice: 21.9,
          totalPrice: 21.9,
        },
      ],
      receiptTotal: 21.9,
    };

    const report = reconcileReceipt(listItems, receipt);

    expect(report.matchedCount).toBe(0);
    expect(report.discrepancyCount).toBe(1);
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0].status).toBe("price_diff");
    expect(report.rows[0].priceDelta).toBe(3.4);
    expect(report.rows[0].qtyDelta).toBe(0);
    expect(report.delta).toBe(3.4);
  });

  it("detects quantity discrepancies with accurate qtyDelta", () => {
    const listItems: ShoppingItem[] = [
      makeListItem({
        id: "item-iogurte",
        name: "Iogurte Natural",
        quantity: 2,
        unit: "un",
        unitPrice: 4.0,
        totalPrice: 8.0,
      }),
    ];

    const receipt: ReceiptOcrInput = {
      items: [
        {
          name: "IOGURTE NATURAL",
          quantity: 3,
          unit: "un",
          unitPrice: 4.0,
          totalPrice: 12.0,
        },
      ],
      receiptTotal: 12.0,
    };

    const report = reconcileReceipt(listItems, receipt);

    expect(report.matchedCount).toBe(0);
    expect(report.discrepancyCount).toBe(1);
    expect(report.rows[0].status).toBe("qty_diff");
    expect(report.rows[0].qtyDelta).toBe(1);
    expect(report.rows[0].priceDelta).toBe(4.0);
  });

  it("flags extra receipt items as missing_in_list and missing list items as missing_in_receipt, sorted before matched rows", () => {
    const listItems: ShoppingItem[] = [
      makeListItem({
        id: "item-banana",
        name: "Banana Prata",
        quantity: 1,
        unit: "kg",
        unitPrice: 6.5,
        totalPrice: 6.5,
      }),
      makeListItem({
        id: "item-detergente",
        name: "Detergente Neutro",
        quantity: 2,
        unit: "un",
        unitPrice: 2.5,
        totalPrice: 5.0,
      }),
    ];

    const receipt: ReceiptOcrInput = {
      items: [
        {
          name: "BANANA PRATA",
          quantity: 1,
          unit: "kg",
          unitPrice: 6.5,
          totalPrice: 6.5,
        },
        {
          name: "CHOCOLATE AO LEITE LACTA",
          quantity: 1,
          unit: "un",
          unitPrice: 9.9,
          totalPrice: 9.9,
        },
      ],
      receiptTotal: 16.4,
    };

    const report = reconcileReceipt(listItems, receipt);

    expect(report.matchedCount).toBe(1);
    expect(report.discrepancyCount).toBe(2);
    expect(report.missingInListCount).toBe(1);
    expect(report.missingInReceiptCount).toBe(1);
    expect(report.delta).toBe(4.9);

    expect(report.rows.map((r) => r.status)).toEqual([
      "missing_in_list",
      "missing_in_receipt",
      "matched",
    ]);

    const missingInListRow = report.rows[0];
    expect(missingInListRow.receiptItem?.name).toBe("CHOCOLATE AO LEITE LACTA");
    expect(missingInListRow.priceDelta).toBe(9.9);
    expect(missingInListRow.listItem).toBeUndefined();

    const missingInReceiptRow = report.rows[1];
    expect(missingInReceiptRow.listItem?.id).toBe("item-detergente");
    expect(missingInReceiptRow.priceDelta).toBe(-5.0);
    expect(missingInReceiptRow.receiptItem).toBeUndefined();
  });
  it("treats 500 g vs 505 g as matched consistently with 0.5 kg vs 0.505 kg", () => {
    const listItems: ShoppingItem[] = [
      makeListItem({
        id: "item-presunto",
        name: "Presunto Cozido",
        quantity: 500,
        unit: "g",
        unitPrice: 0.04,
        totalPrice: 20.0,
      }),
    ];

    const receipt: ReceiptOcrInput = {
      items: [
        {
          name: "PRESUNTO COZIDO",
          quantity: 505,
          unit: "g",
          unitPrice: 0.04,
          totalPrice: 20.0,
        },
      ],
      receiptTotal: 20.0,
    };

    const report = reconcileReceipt(listItems, receipt);

    expect(report.matchedCount).toBe(1);
    expect(report.discrepancyCount).toBe(0);
    expect(report.rows[0].status).toBe("matched");
    expect(report.rows[0].qtyDelta).toBe(0.005);
  });
});

describe("buildReceiptReconciliationSummary", () => {
  it("produces Firestore-valid matched summary with clamped strings and integer counts", () => {
    const longMarketName = "M".repeat(200);
    const longNotes = "N".repeat(1500);

    const report = reconcileReceipt(
      [
        makeListItem({
          id: "item-1",
          name: "Açúcar Refinado",
          quantity: 1,
          unit: "kg",
          unitPrice: 5.0,
          totalPrice: 5.0,
        }),
      ],
      {
        supermarketName: longMarketName,
        items: [
          {
            name: "ACUCAR REFINADO",
            quantity: 1,
            unit: "kg",
            unitPrice: 5.0,
            totalPrice: 5.0,
          },
        ],
        receiptTotal: 5.0,
      }
    );

    const summary = buildReceiptReconciliationSummary(report, {
      notes: longNotes,
    });

    expect(summary.status).toBe("matched");
    expect(summary.supermarketName).toHaveLength(120);
    expect(summary.notes).toHaveLength(1000);
    expect(summary.receiptTotal).toBe(5);
    expect(summary.listTotal).toBe(5);
    expect(summary.delta).toBe(0);
    expect(Number.isInteger(summary.matchedCount)).toBe(true);
    expect(Number.isInteger(summary.discrepancyCount)).toBe(true);
    expect(summary.matchedCount).toBe(1);
    expect(summary.discrepancyCount).toBe(0);
    expect(summary.reconciledAt).toBeTruthy();
    expect(Number.isNaN(Date.parse(summary.reconciledAt!))).toBe(false);
  });

  it("keeps status as 'discrepancies' when applied: true is passed on a report with unresolved discrepancies, and sets 'applied' only when fully reconciled", () => {
    const discrepancyReport = reconcileReceipt(
      [
        makeListItem({
          id: "item-1",
          name: "Pão de Forma",
          quantity: 1,
          unit: "pct",
          unitPrice: 8.0,
          totalPrice: 8.0,
        }),
      ],
      {
        items: [
          {
            name: "PAO FORMA",
            quantity: 1,
            unit: "pct",
            unitPrice: 9.5,
            totalPrice: 9.5,
          },
        ],
        receiptTotal: 9.5,
      }
    );

    const discrepancySummary =
      buildReceiptReconciliationSummary(discrepancyReport);
    expect(discrepancySummary.status).toBe("discrepancies");
    expect(discrepancySummary.supermarketName).toBeUndefined();
    expect(discrepancySummary.notes).toBeUndefined();

    const partialAppliedSummary = buildReceiptReconciliationSummary(
      discrepancyReport,
      {
        applied: true,
        notes: "   ",
      }
    );
    expect(partialAppliedSummary.status).toBe("discrepancies");
    expect(partialAppliedSummary.notes).toBeUndefined();

    const resolvedReport = reconcileReceipt(
      [
        makeListItem({
          id: "item-1",
          name: "Pão de Forma",
          quantity: 1,
          unit: "pct",
          unitPrice: 9.5,
          totalPrice: 9.5,
        }),
      ],
      {
        items: [
          {
            name: "PAO FORMA",
            quantity: 1,
            unit: "pct",
            unitPrice: 9.5,
            totalPrice: 9.5,
          },
        ],
        receiptTotal: 9.5,
      }
    );

    const appliedSummary = buildReceiptReconciliationSummary(resolvedReport, {
      applied: true,
    });
    expect(appliedSummary.status).toBe("applied");
  });
});

describe("compressReceiptImage", () => {
  it("returns original blob safely when canvas/image decoding is unavailable", async () => {
    const original = new Blob(["fake-image-bytes"], { type: "image/jpeg" });
    const result = await compressReceiptImage(original);
    expect(result).toBe(original);
  });
});
