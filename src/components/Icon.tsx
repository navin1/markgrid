// Small inline SVG icon set (stroke-based, 16px). Icons are decorative: buttons carry labels.

const PATHS: Record<string, string> = {
  undo: 'M4 7h6a3.5 3.5 0 0 1 0 7H7M4 7l3-3M4 7l3 3',
  redo: 'M12 7H6a3.5 3.5 0 0 0 0 7h3M12 7L9 4M12 7l-3 3',
  bold: 'M5 3h4a2.5 2.5 0 0 1 0 5H5zM5 8h5a2.5 2.5 0 0 1 0 5H5z',
  italic: 'M7 3h5M4 13h5M10 3L6 13',
  underline: 'M5 3v5a3 3 0 0 0 6 0V3M4 14h8',
  strike: 'M3 8h10M11 4.5C10.5 3.6 9.4 3 8 3 6.3 3 5 3.9 5 5.2c0 .9.6 1.5 1.5 1.9M5 11.5c.5.9 1.6 1.5 3 1.5 1.7 0 3-.9 3-2.2 0-.5-.2-1-.6-1.3',
  code: 'M6 4L2 8l4 4M10 4l4 4-4 4',
  link: 'M7 9a3 3 0 0 0 4.2.3l2-2a3 3 0 0 0-4.2-4.2l-.8.8M9 7a3 3 0 0 0-4.2-.3l-2 2a3 3 0 0 0 4.2 4.2l.8-.8',
  ul: 'M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01',
  ol: 'M6 4h8M6 8h8M6 12h8M2 3l1-.5V6M2 9.5c.3-.4.7-.5 1-.5.5 0 1 .3 1 .8 0 .7-2 1.2-2 2.2h2',
  task: 'M2 3h3v3H2zM2 10h3v3H2zM2.5 11.5l.8.8 1.4-1.6M7 4.5h7M7 11.5h7',
  quote: 'M3 4h3v4H4l-1 3M9 4h3v4h-2l-1 3',
  codeblock: 'M2 3h12v10H2zM5 6.5L3.8 8 5 9.5M11 6.5l1.2 1.5L11 9.5M8.8 6L7.2 10',
  hr: 'M2 8h12M4 4.5h8M4 11.5h8',
  table: 'M2 3h12v10H2zM2 6.5h12M2 10h12M6 3v10M10 3v10',
  textColor: 'M4 11L8 2l4 9M5.4 8h5.2',
  highlight: 'M9.5 2.5l4 4-6 6H3.5v-4zM2 14h7',
  clear: 'M3 13h6M6 3h7M9.5 3L7 13M3 3l10 10',
  alignLeft: 'M2 3h12M2 6.5h8M2 10h12M2 13.5h8',
  alignCenter: 'M2 3h12M4 6.5h8M2 10h12M4 13.5h8',
  alignRight: 'M2 3h12M6 6.5h8M2 10h12M6 13.5h8',
  wrap: 'M2 3h12M2 8h9.5a2.5 2.5 0 0 1 0 5H8m0 0l1.5-1.5M8 13l1.5 1.5M2 13h3',
  rowAbove: 'M2 9h12v5H2zM8 1.5v5M5.5 4L8 1.5 10.5 4',
  rowBelow: 'M2 2h12v5H2zM8 9.5v5M5.5 12L8 14.5 10.5 12',
  colLeft: 'M9 2h5v12H9zM1.5 8h5M4 5.5L6.5 8 4 10.5',
  colRight: 'M2 2h5v12H2zM9.5 8h5M12 5.5L14.5 8 12 10.5',
  delRow: 'M2 5h12v6H2zM5 3l6 10M11 3L5 13',
  delCol: 'M5 2h6v12H5zM3 5l10 6M3 11l10-6',
  size: 'M2 8h12M2 8l2.5-2.5M2 8l2.5 2.5M14 8l-2.5-2.5M14 8l-2.5 2.5',
  find: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.5 10.5L14 14',
  save: 'M3 2h8l3 3v9H3zM5 2v4h5V2M5 14V9h6v5',
  export: 'M8 2v8M5 7l3 3 3-3M3 11v3h10v-3',
  open: 'M2 4h4l1.5 1.5H14V13H2z',
  globe: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12',
  sun: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1',
  moon: 'M13.5 10A6 6 0 0 1 6 2.5 6 6 0 1 0 13.5 10z',
  plus: 'M8 3v10M3 8h10',
  close: 'M4 4l8 8M12 4l-8 8',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  chevron: 'M4 6l4 4 4-4',
  markdown: 'M1.5 3.5h13v9h-13zM4 10V6l2 2.2L8 6v4M11 6v4M9.6 8.6L11 10l1.4-1.4',
  sheet: 'M2 2h12v12H2zM2 6h12M2 10h12M6 2v12',
  help: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM6.2 6.2A1.9 1.9 0 0 1 8 5c1.1 0 2 .7 2 1.7 0 1.4-2 1.6-2 3M8 11.5h.01',
  info: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 7.5V11M8 5h.01',
  warning: 'M8 2l6.5 11.5h-13zM8 6.5v3.5M8 12h.01',
  check: 'M3 8.5l3 3 7-7',
};

export function Icon({ name, size = 16 }: { name: keyof typeof PATHS | string; size?: number }) {
  const d = PATHS[name];
  return (
    <svg
      className="gm-icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {d && <path d={d} />}
    </svg>
  );
}
