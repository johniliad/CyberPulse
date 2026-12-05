declare module 'pdfkit' {
  export const PDFDocument: any;
  const PDFDocumentDefault: any;
  export default PDFDocumentDefault;
}
declare module 'pdfkit/output' {
  export function toBlob(document: any): Promise<Blob>;
  export function toBytes(document: any): Promise<Uint8Array>;
}
