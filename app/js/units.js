// units.js — conversions between millimetres (internal), imperial, metric and
// prototype "scale" units. `scaleRatio` is e.g. 87.1 for HO.

export const MM_PER_INCH = 25.4;

// Format a real-model length (mm) for the given unit system.
export function formatLength(mm, unit, scaleRatio) {
  switch (unit) {
    case "mm":
      return `${round(mm, 1)} mm`;
    case "cm":
      return `${round(mm / 10, 2)} cm`;
    case "m":
      return `${round(mm / 1000, 3)} m`;
    case "in":
      return `${round(mm / MM_PER_INCH, 3)}″`;
    case "ft-in": {
      const totalIn = mm / MM_PER_INCH;
      const ft = Math.floor(totalIn / 12);
      const inch = totalIn - ft * 12;
      if (ft === 0) return `${round(inch, 2)}″`;
      return `${ft}′ ${round(inch, 1)}″`;
    }
    case "scale-ft": {
      // Prototype size: real length * ratio, expressed in feet.
      const protoIn = (mm * scaleRatio) / MM_PER_INCH;
      const ft = protoIn / 12;
      return `${round(ft, 1)} scale ft`;
    }
    case "scale-m": {
      const protoM = (mm * scaleRatio) / 1000;
      return `${round(protoM, 2)} scale m`;
    }
    default:
      return `${round(mm, 1)} mm`;
  }
}

// Convert a value in a display unit to mm (used by grid spacing input, etc.).
export function toMm(value, unit, scaleRatio) {
  switch (unit) {
    case "mm": return value;
    case "cm": return value * 10;
    case "m": return value * 1000;
    case "in": return value * MM_PER_INCH;
    case "ft-in": return value * 12 * MM_PER_INCH; // interpret as feet
    case "scale-ft": return (value * 12 * MM_PER_INCH) / scaleRatio;
    case "scale-m": return (value * 1000) / scaleRatio;
    default: return value;
  }
}

// A sensible default MINOR grid spacing (mm) for each unit.
export function defaultGridMm(unit, scaleRatio) {
  switch (unit) {
    case "mm": return 10;
    case "cm": return 10;
    case "m": return 100;
    case "in": return MM_PER_INCH;              // 1 inch
    case "ft-in": return MM_PER_INCH;           // 1 inch (major = 1 foot)
    case "scale-ft": return (12 * MM_PER_INCH) / scaleRatio; // 1 scale foot
    case "scale-m": return 1000 / scaleRatio;   // 1 scale metre
    default: return 10;
  }
}

// A sensible default MAJOR grid spacing (mm) — the bold lines.
export function defaultMajorMm(unit, scaleRatio) {
  switch (unit) {
    case "mm": return 100;
    case "cm": return 100;
    case "m": return 1000;
    case "in": return 12 * MM_PER_INCH;         // 1 foot
    case "ft-in": return 12 * MM_PER_INCH;      // 1 foot
    case "scale-ft": return (120 * MM_PER_INCH) / scaleRatio; // 10 scale feet
    case "scale-m": return 10000 / scaleRatio;  // 10 scale metres
    default: return 100;
  }
}

export const UNIT_LABELS = {
  mm: "Millimetres",
  cm: "Centimetres",
  m: "Metres",
  in: "Inches",
  "ft-in": "Feet & inches",
  "scale-ft": "Scale feet",
  "scale-m": "Scale metres",
};

function round(n, dp) {
  const f = Math.pow(10, dp);
  return Math.round(n * f) / f;
}
