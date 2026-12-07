import { generateInvoicePdf } from './src/app/actions/invoice-pdf';
const mockInvoice = {
  id: "test", invoiceNumber: "INV-001", status: "draft",
  billingName: "Test Client", billingAddress: "", billingPhone: "", billingEmail: "", billingGstin: "",
  companyName: "Test Co", companyAddress: "", companyPhone: "", companyEmail: "", companyGstin: "", companyLogoUrl: "",
  issueDate: "2024-01-01", dueDate: "2024-01-31", currency: "INR",
  items: [{ description: "Service", hsn: "", qty: 1, unitPrice: 1000, gstRate: 18, cgst: 90, sgst: 90, igst: 0, amount: 1180 }],
  subtotal: 1000, discountAmount: 0, taxableAmount: 1000,
  totalCgst: 90, totalSgst: 90, totalIgst: 0, total: 1180,
  amountPaid: 0, amountDue: 1180, isInterstate: false, payments: [],
  bankName: "", bankAccount: "", bankIfsc: "", bankBranch: "", upiId: "", bankAccountName: "",
  createdAt: null, updatedAt: null,
};
generateInvoicePdf(mockInvoice).then(r => console.log("SUCCESS, size:", r.base64.length)).catch(e => { console.error("ERROR:", e.message); console.error(e.stack); });