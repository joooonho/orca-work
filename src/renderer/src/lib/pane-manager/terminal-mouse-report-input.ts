// Mouse reports (SGR "\x1b[<b;x;yM" and X10 "\x1b[M...") are the one kind of
// input xterm flags as user input that is tied to pointer position on the
// current frame rather than to a keystroke.
export function isMouseReportInput(data: string): boolean {
  return (
    data.charCodeAt(0) === 0x1b &&
    data.charAt(1) === '[' &&
    (data.charAt(2) === '<' || data.charAt(2) === 'M')
  )
}
