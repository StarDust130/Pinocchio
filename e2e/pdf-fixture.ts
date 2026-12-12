/** Build a minimal standard-font PDF with a separate content stream for each page. */
export function pagePdf(pages: string[], imageOnPage?: number): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${4 + index * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const [index, text] of pages.entries()) {
    const escaped = text.replace(/[()\\]/gu, "\\$&");
    const textContent = text
      ? `BT /F1 14 Tf 16 TL 40 720 Td (${escaped.split("\n").join(") Tj T* (")}) Tj ET`
      : "0 0 50 50 re f";
    const image = index + 1 === imageOnPage ? "\nq 120 0 0 120 40 450 cm BI /W 1 /H 1 /CS /G /BPC 8 /F /AHx ID ff> EI Q" : "";
    const content = textContent + image;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`,
    );
    objects.push(
      `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    );
  }
  let file = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(file);
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = Buffer.byteLength(file);
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets)
    file += `${String(offset).padStart(10, "0")} 00000 n \n`;
  return Buffer.from(
    file +
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`,
  );
}
