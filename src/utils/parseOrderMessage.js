function normalizeText(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseQuantity(rawLine) {
  const line = normalizeText(rawLine);

  const patterns = [
    { regex: /^(\d+(?:\.\d+)?)\s*(kg|kilo|kilos|k|kg\.)\b/, multiplier: 1, unit: "kg" },
    { regex: /^(\d+)\/(\d+)\s*(kg|kilo|kilos|k)?\b/, fraction: true, unit: "kg" },
    { regex: /^(medio|media|1\/2|0\.5|\.5)\s*(kg|kilo|kilos|k)?\b/, fixed: 0.5, unit: "kg" },
    { regex: /^(\d+(?:\.\d+)?)\s*(pieza|piezas|pz)\b/, multiplier: 1, unit: "piece" },
    { regex: /^(\d+(?:\.\d+)?)\s*(caja|cajas|domo|domos)\b/, multiplier: 1, unit: "box" },
  ];

  for (const pattern of patterns) {
    const match = line.match(pattern.regex);
    if (!match) continue;

    if (pattern.fraction) {
      const numerator = Number(match[1]);
      const denominator = Number(match[2]);

      if (!denominator) return null;

      return {
        quantity: numerator / denominator,
        unitType: pattern.unit,
        matchedText: match[0],
      };
    }

    if (pattern.fixed != null) {
      return {
        quantity: pattern.fixed,
        unitType: pattern.unit,
        matchedText: match[0],
      };
    }

    return {
      quantity: Number(match[1]) * pattern.multiplier,
      unitType: pattern.unit,
      matchedText: match[0],
    };
  }

  return null;
}

function isProbablyRoutePointLine(normalizedLine, routeAliasesMap) {
  const routeAliases = Array.from(routeAliasesMap.keys());

  return routeAliases.some((alias) => {
    return (
      normalizedLine === alias ||
      normalizedLine.includes(alias) ||
      alias.includes(normalizedLine)
    );
  });
}

function detectCustomer(lines, routeAliasesMap) {
  const candidates = lines
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => {
      const normalized = normalizeText(line);

      if (normalized.length < 3) return false;

      if (/\d/.test(normalized)) return false;

      if (isProbablyRoutePointLine(normalized, routeAliasesMap)) return false;

      return true;
    });

  return candidates.length > 0 ? candidates[candidates.length - 1] : null;
}

function findRoutePoint(lines, routeAliasesMap) {
  for (const line of lines) {
    const normalizedLine = normalizeText(line);

    for (const [alias, routePoint] of routeAliasesMap.entries()) {
      if (
        normalizedLine === alias ||
        normalizedLine.includes(alias) ||
        alias.includes(normalizedLine)
      ) {
        return routePoint;
      }
    }
  }

  return null;
}

function findProducts(lines, weeklyProducts) {
  const items = [];

  for (const line of lines) {
    const quantityData = parseQuantity(line);
    if (!quantityData) continue;

    const remainder = line.replace(quantityData.matchedText, "").trim();
    const normalizedLine = normalizeText(remainder);

    const matchedProduct = weeklyProducts.find((product) => {
      const productNames = [
        product.display_name,
        ...(Array.isArray(product.aliases) ? product.aliases : []),
      ];

      return productNames.some((name) => {
        const normalizedName = normalizeText(name);
        return (
          normalizedLine === normalizedName ||
          normalizedLine.includes(normalizedName) ||
          normalizedName.includes(normalizedLine)
        );
      });
    });

    if (!matchedProduct) continue;

    items.push({
      productId: matchedProduct.product_id,
      productName: matchedProduct.display_name,
      quantity: quantityData.quantity,
      unitType: quantityData.unitType || matchedProduct.unit_type,
      unitPrice: Number(matchedProduct.price),
      totalPrice: Number(matchedProduct.price) * Number(quantityData.quantity),
      sourceLine: line,
    });
  }

  return items;
}

export function parseOrderMessage({ rawText, weeklyProducts, routePoints }) {
  const lines = rawText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const routeAliasesMap = new Map();

  for (const point of routePoints) {
    const aliases = [point.name, ...(Array.isArray(point.aliases) ? point.aliases : [])];

    for (const alias of aliases) {
      const normalizedAlias = normalizeText(alias);
      if (!normalizedAlias) continue;

      routeAliasesMap.set(normalizedAlias, {
        id: point.id,
        name: point.name,
      });
    }
  }

  const routePoint = findRoutePoint(lines, routeAliasesMap);
  const customerName = detectCustomer(lines, routeAliasesMap);
  const items = findProducts(lines, weeklyProducts);

  const subtotal = items.reduce((sum, item) => sum + item.totalPrice, 0);

  let parseStatus = "parsed";

  if (!customerName || !routePoint || items.length === 0) {
    parseStatus = "needs_review";
  }

  return {
    rawText,
    customerName,
    routePoint,
    items,
    subtotal,
    total: subtotal,
    parseStatus,
  };
}