'use client';

export default function InvoiceError({ error }: { error: Error }) {
  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
      <div className="bg-white rounded-lg shadow p-8 max-w-lg w-full text-center">
        <h1 className="text-xl font-bold text-red-600 mb-2">Unable to load invoice</h1>
        <p className="text-gray-500 text-sm mb-4">
          There was a problem loading this invoice. Please try again or contact support.
        </p>
        <details className="text-left text-xs text-gray-400 bg-gray-50 rounded p-3">
          <summary className="cursor-pointer font-medium">Error details</summary>
          <pre className="mt-2 whitespace-pre-wrap break-all">{error?.message}</pre>
        </details>
      </div>
    </div>
  );
}
