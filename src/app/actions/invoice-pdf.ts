﻿'use server';

import React from 'react';
import path from 'path';
import fs from 'fs';
import { Document, Page, View, Text, Image, StyleSheet, renderToBuffer, Font } from '@react-pdf/renderer';
import { getDefaultCompanyProfile } from '@/lib/company-profile-server';
import type { Invoice } from '@/lib/types';
import { upiPayLink } from '@/lib/invoice-utils';

const PRIMARY = '#2563EB';
const GOLD = '#F49E09';
const PALEBLUE = '#EFF6FF';
const TEXT = '#222222';
const MUTED = '#6B7280';
const BORDER = '#CBD5E1';
const WHITE = '#FFFFFF';

// Register NotoSans at module load — supports the rupee glyph (U+20B9), Helvetica does not
let fontsRegistered = false;
try {
  const regularPath = path.join(process.cwd(), 'public', 'fonts', 'NotoSans-Regular.ttf');
  const boldPath    = path.join(process.cwd(), 'public', 'fonts', 'NotoSans-Bold.ttf');
  if (fs.existsSync(regularPath) && fs.existsSync(boldPath)) {
    Font.register({
      family: 'NotoSans',
      fonts: [
        { src: regularPath, fontWeight: 400 },
        { src: boldPath,    fontWeight: 700 },
      ],
    });
    fontsRegistered = true;
  }
} catch { /* fall back to Helvetica */ }

// Font helpers — resolved once at module load after registration attempt
const F  = fontsRegistered ? 'NotoSans' : 'Helvetica';
// For bold: NotoSans uses fontWeight 700; Helvetica uses a separate family name
const boldStyle = fontsRegistered
  ? { fontFamily: 'NotoSans' as const, fontWeight: 700 as const }
  : { fontFamily: 'Helvetica-Bold' as const };

function fmtDate(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtINR(n: number): string {
  const symbol = fontsRegistered ? '₹' : 'Rs. ';
  return symbol + new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

const styles = StyleSheet.create({
  page: { paddingTop: 18, paddingHorizontal: 32, paddingBottom: 32, fontFamily: F, fontSize: 9, color: TEXT },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', height: 70, marginBottom: 12 },
  logo: { width: 140, height: 70, objectFit: 'contain' },
  companyBlock: { flex: 1, paddingLeft: 12 },
  companyName: { ...boldStyle, fontSize: 20, color: PRIMARY, marginBottom: 3 },
  companyDetail: { fontSize: 8, color: MUTED, marginBottom: 1 },
  goldRule: { borderBottomWidth: 2, borderBottomColor: GOLD, marginBottom: 10 },
  titleBadge: { borderWidth: 1.5, borderColor: PRIMARY, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 3, alignSelf: 'flex-start' },
  titleText: { color: PRIMARY, ...boldStyle, fontSize: 9, letterSpacing: 0.5 },
  invoiceMeta: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12, backgroundColor: PALEBLUE, borderRadius: 4, paddingVertical: 8, paddingHorizontal: 12, borderLeftWidth: 3, borderLeftColor: PRIMARY },
  metaBox: { flex: 1, paddingRight: 10 },
  metaLabel: { fontSize: 7.5, color: MUTED, marginBottom: 2, ...boldStyle },
  metaValue: { ...boldStyle, fontSize: 9 },
  billRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  billBox: { flex: 1, paddingRight: 8 },
  billTitle: { ...boldStyle, fontSize: 8.5, color: PRIMARY, marginBottom: 3, textTransform: 'uppercase' },
  billText: { fontSize: 8, color: TEXT, marginBottom: 1 },
  tableHeader: { flexDirection: 'row', backgroundColor: PRIMARY, padding: 5 },
  th: { color: WHITE, ...boldStyle, fontSize: 8 },
  tableRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: BORDER, padding: 5 },
  tableRowAlt: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: BORDER, padding: 5, backgroundColor: PALEBLUE },
  td: { fontSize: 8, color: TEXT },
  totalsSection: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 },
  totalsBox: { width: 220 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  totalLabel: { fontSize: 8, color: MUTED },
  totalValue: { fontSize: 8, color: TEXT, textAlign: 'right' },
  totalRowBold: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3, borderTopWidth: 1, borderTopColor: PRIMARY, marginTop: 2 },
  totalLabelBold: { ...boldStyle, fontSize: 9, color: PRIMARY },
  totalValueBold: { ...boldStyle, fontSize: 9, color: PRIMARY, textAlign: 'right' },
  paymentsSection: { marginTop: 10, borderWidth: 1, borderColor: BORDER, borderRadius: 4, padding: 8 },
  sectionTitle: { ...boldStyle, fontSize: 9, color: TEXT, marginBottom: 4 },
  payRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 },
  payLabel: { fontSize: 8, color: MUTED },
  payValue: { fontSize: 8, color: TEXT },
  qrSection: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 10 },
  qrImage: { width: 80, height: 80 },
  notesSection: { marginTop: 10 },
  notesLabel: { ...boldStyle, fontSize: 8, color: MUTED, marginBottom: 2 },
  notesText: { fontSize: 8, color: TEXT },
  footer: { position: 'absolute', bottom: 20, left: 32, right: 32, borderTopWidth: 1, borderTopColor: BORDER, paddingTop: 6, flexDirection: 'row', justifyContent: 'space-between' },
  footerText: { fontSize: 7.5, color: MUTED },
});

type Props = { invoice: Invoice; qrDataUri?: string };

function InvoiceDocument({ invoice, qrDataUri }: Props) {
  const isInterstate = invoice.isInterstate;

  return React.createElement(Document, {},
    React.createElement(Page, { size: 'A4', style: styles.page },
      // Header
      React.createElement(View, { style: styles.headerRow },
        invoice.companyLogoUrl
          ? React.createElement(Image, { src: invoice.companyLogoUrl, style: styles.logo })
          : React.createElement(View, { style: styles.logo }),
        React.createElement(View, { style: styles.companyBlock },
          React.createElement(Text, { style: styles.companyName }, invoice.companyName),
          invoice.companyAddress
            ? React.createElement(Text, { style: { ...styles.companyDetail, marginBottom: 3 } }, invoice.companyAddress)
            : null,
          React.createElement(View, { style: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 1 } },
            invoice.companyPhone
              ? React.createElement(Text, { style: { ...styles.companyDetail, marginRight: 12 } },
                  React.createElement(Text, { style: { ...boldStyle } }, 'Mobile: '),
                  invoice.companyPhone,
                )
              : null,
            invoice.companyGstin
              ? React.createElement(Text, { style: { ...styles.companyDetail, marginRight: 12 } },
                  React.createElement(Text, { style: { ...boldStyle } }, 'GSTIN: '),
                  invoice.companyGstin,
                )
              : null,
            invoice.companyEmail
              ? React.createElement(Text, { style: styles.companyDetail },
                  React.createElement(Text, { style: { ...boldStyle } }, 'Email: '),
                  invoice.companyEmail,
                )
              : null,
          ),
        ),
        // TAX INVOICE badge — top right corner
        React.createElement(View, { style: styles.titleBadge },
          React.createElement(Text, { style: styles.titleText }, 'TAX INVOICE'),
        ),
      ),
      React.createElement(View, { style: styles.goldRule }),
      // Invoice Meta
      React.createElement(View, { style: styles.invoiceMeta },
        React.createElement(View, { style: styles.metaBox },
          React.createElement(Text, { style: styles.metaLabel }, 'Invoice No.'),
          React.createElement(Text, { style: styles.metaValue }, invoice.invoiceNumber),
        ),
        React.createElement(View, { style: styles.metaBox },
          React.createElement(Text, { style: styles.metaLabel }, 'Issue Date'),
          React.createElement(Text, { style: styles.metaValue }, fmtDate(invoice.issueDate)),
        ),
        React.createElement(View, { style: styles.metaBox },
          React.createElement(Text, { style: styles.metaLabel }, 'Due Date'),
          React.createElement(Text, { style: styles.metaValue }, fmtDate(invoice.dueDate)),
        ),
        React.createElement(View, { style: styles.metaBox },
          React.createElement(Text, { style: styles.metaLabel }, 'Currency'),
          React.createElement(Text, { style: styles.metaValue }, invoice.currency || 'INR'),
        ),
      ),
      // Bill To / Bill From
      React.createElement(View, { style: styles.billRow },
        React.createElement(View, { style: styles.billBox },
          React.createElement(Text, { style: styles.billTitle }, 'Bill From'),
          React.createElement(Text, { style: { ...styles.billText, ...boldStyle } }, invoice.companyName || ''),
          invoice.companyAddress
            ? React.createElement(Text, { style: styles.billText }, invoice.companyAddress)
            : null,
          invoice.companyPhone
            ? React.createElement(Text, { style: styles.billText }, `Ph: ${invoice.companyPhone}`)
            : null,
          invoice.companyEmail
            ? React.createElement(Text, { style: styles.billText }, invoice.companyEmail)
            : null,
          invoice.companyGstin
            ? React.createElement(Text, { style: styles.billText }, `GSTIN: ${invoice.companyGstin}`)
            : null,
        ),
        React.createElement(View, { style: styles.billBox },
          React.createElement(Text, { style: styles.billTitle }, 'Bill To'),
          React.createElement(Text, { style: { ...styles.billText, ...boldStyle } }, invoice.billingName || ''),
          invoice.billingAddress
            ? React.createElement(Text, { style: styles.billText }, invoice.billingAddress)
            : null,
          invoice.billingPhone
            ? React.createElement(Text, { style: styles.billText }, `Ph: ${invoice.billingPhone}`)
            : null,
          invoice.billingEmail
            ? React.createElement(Text, { style: styles.billText }, invoice.billingEmail)
            : null,
          invoice.billingGstin
            ? React.createElement(Text, { style: styles.billText }, `GSTIN: ${invoice.billingGstin}`)
            : null,
        ),
      ),
      // Items Table
      React.createElement(View, { style: styles.tableHeader },
        React.createElement(Text, { style: { ...styles.th, width: 20 } }, '#'),
        React.createElement(Text, { style: { ...styles.th, flex: 3 } }, 'Description'),
        React.createElement(Text, { style: { ...styles.th, width: 50 } }, 'HSN/SAC'),
        React.createElement(Text, { style: { ...styles.th, width: 30 } }, 'Qty'),
        React.createElement(Text, { style: { ...styles.th, width: 60 } }, 'Unit Price'),
        React.createElement(Text, { style: { ...styles.th, width: 35 } }, 'GST%'),
        React.createElement(Text, { style: { ...styles.th, width: 60 } }, 'Tax'),
        React.createElement(Text, { style: { ...styles.th, width: 60 } }, 'Amount'),
      ),
      ...invoice.items.map((item, i) => {
        const tax = isInterstate ? item.igst : item.cgst + item.sgst;
        return React.createElement(View, { key: i, style: i % 2 === 0 ? styles.tableRow : styles.tableRowAlt },
          React.createElement(Text, { style: { ...styles.td, width: 20 } }, String(i + 1)),
          React.createElement(Text, { style: { ...styles.td, flex: 3 } }, item.description),
          React.createElement(Text, { style: { ...styles.td, width: 50 } }, item.hsn || '-'),
          React.createElement(Text, { style: { ...styles.td, width: 30 } }, String(item.qty)),
          React.createElement(Text, { style: { ...styles.td, width: 60 } }, fmtINR(item.unitPrice)),
          React.createElement(Text, { style: { ...styles.td, width: 35 } }, `${item.gstRate}%`),
          React.createElement(Text, { style: { ...styles.td, width: 60 } }, fmtINR(tax)),
          React.createElement(Text, { style: { ...styles.td, width: 60 } }, fmtINR(item.amount)),
        );
      }),
      // Totals + QR + Bank — all in one row
      React.createElement(View, { style: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8, alignItems: 'flex-start' } },
        // Left: QR + Bank Details side by side in one row
        React.createElement(View, { style: { flex: 1, paddingRight: 16, flexDirection: 'row', alignItems: 'flex-start' } },
          qrDataUri
            ? React.createElement(View, { style: { marginRight: 10, alignItems: 'center' } },
                React.createElement(Image, { src: qrDataUri, style: styles.qrImage }),
                React.createElement(Text, { style: { fontSize: 7, color: MUTED, marginTop: 3, textAlign: 'center' } }, `Amount Due`),
                React.createElement(Text, { style: { ...boldStyle, fontSize: 8, color: PRIMARY, textAlign: 'center' } }, fmtINR(invoice.amountDue)),
              )
            : null,
          React.createElement(View, { style: { flex: 1 } },
            qrDataUri
              ? React.createElement(View, { style: { marginBottom: 6 } },
                  React.createElement(Text, { style: { ...styles.notesLabel, marginBottom: 2 } }, 'Pay via UPI'),
                  React.createElement(Text, { style: styles.notesText }, invoice.upiId || ''),
                )
              : null,
            invoice.bankName || invoice.bankAccount
              ? React.createElement(View, { style: { marginTop: qrDataUri ? 6 : 0 } },
                  React.createElement(Text, { style: styles.notesLabel }, 'Bank Details'),
                  ...[
                    invoice.bankAccountName ? ['Name',       invoice.bankAccountName] : null,
                    invoice.bankIfsc        ? ['IFSC Code',  invoice.bankIfsc] : null,
                    invoice.bankAccount     ? ['Account No', invoice.bankAccount] : null,
                    invoice.bankName        ? ['Bank',       `${invoice.bankName}${invoice.bankBranch ? ` - ${invoice.bankBranch}` : ''}`] : null,
                  ].filter(Boolean).map(([label, value], i) =>
                    React.createElement(View, { key: i, style: { flexDirection: 'row', marginBottom: 2 } },
                      React.createElement(Text, { style: { ...boldStyle, fontSize: 7.5, color: TEXT, width: 72 } }, `${label}:`),
                      React.createElement(Text, { style: { ...boldStyle, fontSize: 7.5, color: TEXT, flex: 1 } }, value as string),
                    )
                  ),
                )
              : null,
          ),
        ),
        // Right: Totals
        React.createElement(View, { style: styles.totalsBox },
          React.createElement(View, { style: styles.totalRow },
            React.createElement(Text, { style: styles.totalLabel }, 'Subtotal'),
            React.createElement(Text, { style: styles.totalValue }, fmtINR(invoice.subtotal)),
          ),
          invoice.discountAmount > 0
            ? React.createElement(View, { style: styles.totalRow },
                React.createElement(Text, { style: styles.totalLabel }, 'Discount'),
                React.createElement(Text, { style: styles.totalValue }, `- ${fmtINR(invoice.discountAmount)}`),
              )
            : null,
          React.createElement(View, { style: styles.totalRow },
            React.createElement(Text, { style: styles.totalLabel }, 'Taxable Amount'),
            React.createElement(Text, { style: styles.totalValue }, fmtINR(invoice.taxableAmount)),
          ),
          isInterstate
            ? React.createElement(View, { style: styles.totalRow },
                React.createElement(Text, { style: styles.totalLabel }, 'IGST'),
                React.createElement(Text, { style: styles.totalValue }, fmtINR(invoice.totalIgst)),
              )
            : React.createElement(View, {},
                React.createElement(View, { style: styles.totalRow },
                  React.createElement(Text, { style: styles.totalLabel }, 'CGST'),
                  React.createElement(Text, { style: styles.totalValue }, fmtINR(invoice.totalCgst)),
                ),
                React.createElement(View, { style: styles.totalRow },
                  React.createElement(Text, { style: styles.totalLabel }, 'SGST'),
                  React.createElement(Text, { style: styles.totalValue }, fmtINR(invoice.totalSgst)),
                ),
              ),
          React.createElement(View, { style: styles.totalRowBold },
            React.createElement(Text, { style: styles.totalLabelBold }, 'TOTAL'),
            React.createElement(Text, { style: styles.totalValueBold }, fmtINR(invoice.total)),
          ),
          React.createElement(View, { style: { ...styles.totalRow, marginTop: 4 } },
            React.createElement(Text, { style: styles.totalLabel }, 'Amount Paid'),
            React.createElement(Text, { style: { ...styles.totalValue, color: '#16a34a' } }, fmtINR(invoice.amountPaid)),
          ),
          React.createElement(View, { style: styles.totalRow },
            React.createElement(Text, { style: { ...styles.totalLabel, ...boldStyle } }, 'Amount Due'),
            React.createElement(Text, { style: { ...styles.totalValue, ...boldStyle, color: invoice.amountDue > 0 ? '#dc2626' : '#16a34a' } }, fmtINR(invoice.amountDue)),
          ),
        ),
      ),
      // Authorised Signatory — right-aligned, below totals
      React.createElement(View, { style: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 64 } },
        React.createElement(View, { style: { width: 160, alignItems: 'center' } },
          invoice.signatureUrl
            ? React.createElement(Image, { src: invoice.signatureUrl, style: { width: 120, height: 48, objectFit: 'contain', marginBottom: 4 } })
            : null,
          React.createElement(View, { style: { borderBottomWidth: 1, borderBottomColor: TEXT, width: '100%', marginBottom: 4 } }),
          React.createElement(Text, { style: { ...boldStyle, fontSize: 8, color: TEXT, textAlign: 'center' } }, 'AUTHORISED SIGNATORY'),
          invoice.authorizedSignatory
            ? React.createElement(Text, { style: { fontSize: 7.5, color: TEXT, textAlign: 'center', marginTop: 2 } }, invoice.authorizedSignatory)
            : null,
          React.createElement(Text, { style: { fontSize: 7.5, color: MUTED, textAlign: 'center', marginTop: 2 } }, invoice.companyName || ''),
        ),
      ),
      // Notes & Terms — anchored to bottom of page above footer
      (invoice.notes || invoice.terms)
        ? React.createElement(View, { style: { position: 'absolute', bottom: 44, left: 32, right: 32 } },
            invoice.terms
              ? React.createElement(View, { style: styles.notesSection },
                  React.createElement(Text, { style: styles.notesLabel }, 'Terms & Conditions'),
                  React.createElement(Text, { style: styles.notesText }, invoice.terms),
                )
              : null,
            invoice.notes
              ? React.createElement(View, { style: { ...styles.notesSection, marginTop: 6 } },
                  React.createElement(Text, { style: styles.notesLabel }, 'Notes'),
                  React.createElement(Text, { style: styles.notesText }, invoice.notes),
                )
              : null,
          )
        : null,
      // Footer
      React.createElement(View, { style: styles.footer },
        React.createElement(Text, { style: styles.footerText }, 'Thank you for your business!'),
        React.createElement(Text, { style: styles.footerText }, invoice.invoiceNumber),
      ),
    ),
  );
}

export async function generateInvoicePdf(invoice: Invoice): Promise<{ base64: string; filename: string }> {
  let qrDataUri: string | undefined;
  if (invoice.upiId && invoice.amountDue > 0) {
    try {
      const QRCode = await import('qrcode');
      const link = upiPayLink(invoice.upiId, invoice.companyName, invoice.amountDue);
      qrDataUri = await QRCode.default.toDataURL(link, { width: 200, margin: 1 });
    } catch {
      // QR generation failed — omit it
    }
  }

  const element = React.createElement(InvoiceDocument, { invoice, qrDataUri });
  const buffer = await renderToBuffer(element as any);
  return {
    base64: buffer.toString('base64'),
    filename: `Invoice-${invoice.invoiceNumber}.pdf`,
  };
}

