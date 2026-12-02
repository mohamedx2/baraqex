/**
 * Namespace + attribute-name rules shared by the DOM renderer and the server
 * renderer, so <svg>/<math> trees render the same way on both sides.
 *
 * Elements inside <svg> and <math> must be created with createElementNS;
 * document.createElement() produces inert HTMLUnknownElements that never draw.
 */

export const SVG_NS = 'http://www.w3.org/2000/svg';
export const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
export const XLINK_NS = 'http://www.w3.org/1999/xlink';
export const XML_NS = 'http://www.w3.org/XML/1998/namespace';

/**
 * Namespace for an element of `type` whose parent is in `parentNs`.
 * `undefined` means the default HTML namespace.
 */
export function getNamespace(type: string, parentNs?: string): string | undefined {
  if (type === 'svg') return SVG_NS;
  if (type === 'math') return MATHML_NS;
  return parentNs;
}

/** Namespace that the children of an element of `type` (in namespace `ns`) inherit. */
export function getChildNamespace(type: string, ns?: string): string | undefined {
  // <foreignObject> embeds regular HTML inside SVG.
  if (ns === SVG_NS && type === 'foreignObject') return undefined;
  return ns;
}

// SVG attributes that are genuinely camelCase. Every other camelCase prop on an
// SVG element (strokeWidth, fillOpacity, …) maps to its kebab-case attribute,
// matching React's JSX conventions.
const SVG_CAMEL_ATTRS = new Set([
  'allowReorder', 'attributeName', 'attributeType', 'autoReverse', 'baseFrequency',
  'calcMode', 'clipPathUnits', 'diffuseConstant', 'edgeMode', 'filterUnits',
  'glyphRef', 'gradientTransform', 'gradientUnits', 'kernelMatrix', 'kernelUnitLength',
  'keyPoints', 'keySplines', 'keyTimes', 'lengthAdjust', 'limitingConeAngle',
  'markerHeight', 'markerUnits', 'markerWidth', 'maskContentUnits', 'maskUnits',
  'numOctaves', 'pathLength', 'patternContentUnits', 'patternTransform', 'patternUnits',
  'pointsAtX', 'pointsAtY', 'pointsAtZ', 'preserveAlpha', 'preserveAspectRatio',
  'primitiveUnits', 'refX', 'refY', 'repeatCount', 'repeatDur', 'requiredExtensions',
  'requiredFeatures', 'specularConstant', 'specularExponent', 'spreadMethod',
  'startOffset', 'stdDeviation', 'stitchTiles', 'surfaceScale', 'systemLanguage',
  'tableValues', 'targetX', 'targetY', 'textLength', 'viewBox', 'viewTarget',
  'xChannelSelector', 'yChannelSelector', 'zoomAndPan'
]);

export interface SvgAttribute {
  /** Qualified attribute name to write, e.g. "stroke-width" or "xlink:href". */
  name: string;
  /** Attribute namespace for setAttributeNS, if any. */
  ns?: string;
}

/** Map a JSX prop name on an SVG element to the real attribute. */
export function svgAttribute(key: string): SvgAttribute {
  // xlinkHref / xlink:href  →  xlink:href in the XLink namespace
  const xlink = /^xlink:?([A-Za-z]+)$/.exec(key);
  if (xlink) return { name: 'xlink:' + xlink[1].toLowerCase(), ns: XLINK_NS };

  // xmlSpace / xml:space / xmlLang  →  xml:* in the XML namespace
  const xml = /^xml:?(space|lang|base)$/i.exec(key);
  if (xml) return { name: 'xml:' + xml[1].toLowerCase(), ns: XML_NS };

  if (/[A-Z]/.test(key) && !SVG_CAMEL_ATTRS.has(key)) {
    return { name: key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()) };
  }
  return { name: key };
}
