"use client";

import React, { useState, useMemo } from "react";
import {
  CalendarClock,
  CheckCircle2,
  FileText,
  Loader2,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";

export interface ExpectedRestockItem {
  id: string;
  barcode: string;
  expectedDate: string;
  sourceName: string | null;
  productNote: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ParsedItem {
  barcode: string;
  productNote: string;
}

interface IncomingStockTabProps {
  expectedRestocks: ExpectedRestockItem[];
  buttonBgColor?: string;
  buttonText?: string;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export default function IncomingStockTab({
  expectedRestocks,
  buttonBgColor = "#2D2A38",
  buttonText = "Varsle meg når på lager",
  getAuthHeaders,
  onRefresh,
  onToast,
}: IncomingStockTabProps) {
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [parsedFilename, setParsedFilename] = useState<string>("");
  const [parsedPageCount, setParsedPageCount] = useState<number>(0);
  const [parsedItems, setParsedItems] = useState<ParsedItem[]>([]);
  const [expectedDateInput, setExpectedDateInput] = useState<string>("");
  const [manualBarcode, setManualBarcode] = useState<string>("");
  const [manualNote, setManualNote] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [editingBatch, setEditingBatch] = useState<string | null>(null);
  const [editingBatchDate, setEditingBatchDate] = useState<string>("");

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setParsing(true);
    try {
      const authHeaders = await getAuthHeaders();
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/expected-restocks/parse-pdf", {
        method: "POST",
        headers: { ...authHeaders },
        body: formData,
      });

      const result = await res.json();
      if (!res.ok) {
        onToast(`Error: ${result.error || "Could not read PDF file."}`);
        return;
      }

      setParsedFilename(result.filename || file.name);
      setParsedPageCount(result.pageCount || 1);
      setParsedItems(result.items || []);

      if ((result.items || []).length === 0) {
        onToast("No valid 12-13 digit barcodes found in this PDF.");
      } else {
        onToast(
          `Extracted ${result.items.length} barcodes from ${result.filename} (${result.pageCount} pages).`
        );
      }
    } catch (err) {
      onToast(
        `Error parsing PDF: ${err instanceof Error ? err.message : "Unknown error"}`
      );
    } finally {
      setParsing(false);
      e.target.value = "";
    }
  };

  const handleSaveParsed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expectedDateInput.trim()) {
      onToast("Please enter the expected back-in-stock date text first.");
      return;
    }
    if (parsedItems.length === 0) {
      onToast("Please upload a PDF or add at least one barcode.");
      return;
    }

    setSaving(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch("/api/dashboard", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          action: "save_expected_restocks",
          expectedDate: expectedDateInput.trim(),
          sourceName: parsedFilename || "Manual import",
          items: parsedItems,
        }),
      });
      const result = await res.json();
      if (res.ok) {
        onToast(
          `Saved expected date "${expectedDateInput.trim()}" for ${result.savedCount} barcode(s)!`
        );
        setParsedItems([]);
        setParsedFilename("");
        setParsedPageCount(0);
        setExpectedDateInput("");
        await onRefresh();
      } else {
        onToast(`Error: ${result.error || "Failed to save."}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAddManualBarcode = () => {
    const clean = manualBarcode.trim();
    if (!clean) return;
    if (parsedItems.some((it) => it.barcode === clean)) {
      onToast("Barcode is already in the list.");
      return;
    }
    setParsedItems((prev) => [
      { barcode: clean, productNote: manualNote.trim() },
      ...prev,
    ]);
    if (!parsedFilename) setParsedFilename("Manual entry");
    setManualBarcode("");
    setManualNote("");
  };

  const handleDeleteSingle = async (id: string) => {
    const authHeaders = await getAuthHeaders();
    const res = await fetch("/api/dashboard", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ action: "delete_expected_restock", id }),
    });
    if (res.ok) {
      onToast("Removed expected restock entry.");
      await onRefresh();
    }
  };

  const handleDeleteBatch = async (sourceName: string) => {
    if (
      !window.confirm(
        `Remove all barcodes imported from "${sourceName}"?`
      )
    ) {
      return;
    }
    const authHeaders = await getAuthHeaders();
    const res = await fetch("/api/dashboard", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({
        action: "delete_expected_restock_batch",
        sourceName,
      }),
    });
    if (res.ok) {
      onToast(`Removed shipment "${sourceName}".`);
      await onRefresh();
    }
  };

  const handleUpdateBatchDate = async (sourceName: string) => {
    if (!editingBatchDate.trim()) return;
    const authHeaders = await getAuthHeaders();
    const res = await fetch("/api/dashboard", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({
        action: "update_expected_restock_date",
        sourceName,
        expectedDate: editingBatchDate.trim(),
      }),
    });
    if (res.ok) {
      onToast(`Updated expected date for "${sourceName}".`);
      setEditingBatch(null);
      setEditingBatchDate("");
      await onRefresh();
    }
  };

  // Group saved entries by PDF filename / shipment batch
  const batches = useMemo(() => {
    const map = new Map<
      string,
      { sourceName: string; count: number; expectedDate: string; updatedAt: string }
    >();
    for (const item of expectedRestocks) {
      const key = item.sourceName || "Manual entry";
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          sourceName: key,
          count: 1,
          expectedDate: item.expectedDate,
          updatedAt: item.updatedAt,
        });
      }
    }
    return Array.from(map.values());
  }, [expectedRestocks]);

  const filteredRestocks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return expectedRestocks;
    return expectedRestocks.filter(
      (item) =>
        item.barcode.toLowerCase().includes(q) ||
        item.expectedDate.toLowerCase().includes(q) ||
        (item.productNote || "").toLowerCase().includes(q) ||
        (item.sourceName || "").toLowerCase().includes(q)
    );
  }, [expectedRestocks, searchQuery]);

  return (
    <div className="space-y-8">
      {/* Top Import & Preview Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: PDF Upload & Date Form */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <CalendarClock className="w-5 h-5 text-indigo-600" />
                <h2 className="text-lg font-bold text-slate-900">
                  Import Incoming Stock PDF
                </h2>
              </div>
              <p className="text-sm text-slate-500 mt-1">
                Upload a supplier Proforma Invoice / packing list PDF to automatically extract all product barcodes and set their expected back-in-stock date.
              </p>
            </div>
          </div>

          {/* Step 1: Upload PDF */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              1. Upload Supplier PDF (.pdf)
            </label>
            <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50/60 hover:bg-slate-100/80 hover:border-indigo-400 transition cursor-pointer">
              <div className="flex flex-col items-center justify-center pt-4 pb-5 px-4 text-center">
                {parsing ? (
                  <>
                    <Loader2 className="w-7 h-7 text-indigo-600 animate-spin mb-2" />
                    <p className="text-sm font-semibold text-slate-700">
                      Reading PDF & extracting barcodes...
                    </p>
                  </>
                ) : (
                  <>
                    <Upload className="w-7 h-7 text-slate-400 mb-2" />
                    <p className="text-sm font-semibold text-slate-700">
                      Click to upload PDF file
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Automatically detects all valid 12–13 digit EAN/UPC barcodes
                    </p>
                  </>
                )}
              </div>
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={handleFileChange}
                disabled={parsing}
                className="hidden"
              />
            </label>
          </div>

          {/* Optional: Add single barcode manually */}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={manualBarcode}
              onChange={(e) => setManualBarcode(e.target.value)}
              placeholder="Or add a barcode manually (e.g. 6927595776988)"
              className="flex-1 text-sm border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <input
              type="text"
              value={manualNote}
              onChange={(e) => setManualNote(e.target.value)}
              placeholder="Optional note"
              className="sm:w-44 text-sm border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="button"
              onClick={handleAddManualBarcode}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              + Add
            </button>
          </div>

          {/* Extracted Barcodes Preview + Expected Date Input */}
          <form onSubmit={handleSaveParsed} className="space-y-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                2. Expected Back-in-Stock Text (Free text)
              </label>
              <input
                type="text"
                value={expectedDateInput}
                onChange={(e) => setExpectedDateInput(e.target.value)}
                placeholder='e.g. "Forventet på lager: Mars 2027" or "Midten av februar" or "Uke 10"'
                className="w-full text-sm border border-slate-300 rounded-lg px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <p className="text-xs text-slate-400 mt-1">
                Tip: If you type just a date like <code>Midten av februar</code>, the store displays{" "}
                <code>Forventet på lager: Midten av februar</code>. If you start with{" "}
                <code>Forventet</code>, it shows your exact text as-is.
              </p>
            </div>

            {parsedItems.length > 0 ? (
              <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <FileText className="w-4 h-4 text-indigo-600" />
                    <span>
                      {parsedFilename} ({parsedPageCount || 1} page
                      {parsedPageCount === 1 ? "" : "s"}) —{" "}
                      <span className="text-indigo-700">
                        {parsedItems.length} barcodes ready to import
                      </span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setParsedItems([]);
                      setParsedFilename("");
                    }}
                    className="text-xs text-slate-500 hover:text-red-600 cursor-pointer"
                  >
                    Clear list
                  </button>
                </div>

                <div className="max-h-52 overflow-y-auto divide-y divide-slate-200 bg-white rounded-lg border border-slate-200">
                  {parsedItems.map((item) => (
                    <div
                      key={item.barcode}
                      className="flex items-center justify-between px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono font-semibold text-slate-900 shrink-0">
                          {item.barcode}
                        </span>
                        {item.productNote ? (
                          <span className="text-slate-500 truncate">
                            {item.productNote}
                          </span>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setParsedItems((prev) =>
                            prev.filter((p) => p.barcode !== item.barcode)
                          )
                        }
                        className="text-slate-400 hover:text-red-600 p-1 cursor-pointer shrink-0"
                        title="Remove from import"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={saving || parsedItems.length === 0 || !expectedDateInput.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-[#2D2A38] hover:bg-[#3D384D] disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>
                {saving
                  ? "Saving to store..."
                  : `Save Expected Date for ${parsedItems.length} Barcode${
                      parsedItems.length === 1 ? "" : "s"
                    }`}
              </span>
            </button>
          </form>
        </div>

        {/* Right Column: Live Storefront Preview */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 flex flex-col justify-between space-y-5">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Storefront Preview
            </span>
            <h3 className="text-base font-bold text-slate-900 mt-1">
              How customers see it
            </h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Shown automatically on out-of-stock product pages whose variant barcode matches an incoming shipment. Automatically hidden once the item is back in stock.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Utsolgt produkt
            </div>
            <button
              type="button"
              disabled
              style={{ backgroundColor: buttonBgColor }}
              className="w-full py-3.5 px-4 rounded text-white text-xs font-bold uppercase tracking-wider text-center opacity-95"
            >
              {buttonText}
            </button>
            <div className="text-center text-xs text-slate-600 font-medium pt-0.5">
              {expectedDateInput.trim()
                ? /^forventet/i.test(expectedDateInput.trim())
                  ? expectedDateInput.trim()
                  : `Forventet tilbake på lager: ${expectedDateInput.trim()}`
                : "Forventet tilbake på lager: Midten av februar"}
            </div>
          </div>

          <div className="text-xs text-slate-500 bg-indigo-50/70 border border-indigo-100 rounded-xl p-3.5 leading-relaxed">
            <strong className="text-indigo-900">Zero Neon Wakeups:</strong>{" "}
            Expected restock dates are bundled directly into your cached widget response on Vercel CDN.
          </div>
        </div>
      </div>

      {/* Active Shipments (Grouped by PDF Batch) */}
      {batches.length > 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h3 className="text-base font-bold text-slate-900">
              Active Incoming Shipments ({batches.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Update the expected date for an entire shipment if delayed, or delete it once arrived.
            </p>
          </div>
          <div className="divide-y divide-slate-200">
            {batches.map((b) => (
              <div
                key={b.sourceName}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-indigo-600" />
                    <span>{b.sourceName}</span>
                    <span className="text-xs font-medium bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
                      {b.count} barcode{b.count === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    Current text:{" "}
                    <strong className="text-slate-800">{b.expectedDate}</strong>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {editingBatch === b.sourceName ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={editingBatchDate}
                        onChange={(e) => setEditingBatchDate(e.target.value)}
                        placeholder="New expected date..."
                        className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 w-48"
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdateBatchDate(b.sourceName)}
                        className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#2D2A38] text-white cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingBatch(null)}
                        className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1.5 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBatch(b.sourceName);
                          setEditingBatchDate(b.expectedDate);
                        }}
                        className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Edit Date
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBatch(b.sourceName)}
                        className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        Delete Batch
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* All Tracked Incoming Barcodes Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              All Tracked Incoming Barcodes ({expectedRestocks.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Matched automatically against your Shopify variant barcodes.
            </p>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search barcode, note, date..."
              className="pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-5">Barcode (EAN/UPC)</th>
                <th className="py-3 px-4">Product Note (from PDF)</th>
                <th className="py-3 px-4">Expected Date Text</th>
                <th className="py-3 px-4">Shipment / PDF</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filteredRestocks.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-10 px-6 text-center text-slate-500 text-xs"
                  >
                    No incoming restock barcodes saved yet. Upload a supplier PDF above to get started.
                  </td>
                </tr>
              ) : (
                filteredRestocks.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-5 font-mono text-xs font-semibold text-slate-900">
                      {item.barcode}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate">
                      {item.productNote || "—"}
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700">
                        {item.expectedDate}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500">
                      {item.sourceName || "Manual"}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteSingle(item.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
