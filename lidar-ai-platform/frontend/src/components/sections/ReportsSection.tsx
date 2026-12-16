'use client';

import React, { useEffect, useState } from 'react';
import { FileText, Download, FileSpreadsheet, FileJson, RefreshCw } from 'lucide-react';
import { Dataset } from '@/types/lidar';
import { api } from '@/lib/api';

interface ReportsSectionProps {
  activeDataset: Dataset | null;
  onNotify: (
    type: 'success' | 'error' | 'warning' | 'info',
    title: string,
    message: string
  ) => void;
}

export function ReportsSection({ activeDataset, onNotify }: ReportsSectionProps) {
  const [reportJson, setReportJson] = useState<Record<string, unknown> | null>(
    null
  );
  const [loading, setLoading] = useState(false);

  const loadPreview = async () => {
    if (!activeDataset) {
      setReportJson(null);
      return;
    }
    setLoading(true);
    try {
      const data = await api.getReportPreview(activeDataset.id);
      setReportJson(data);
    } catch (err) {
      onNotify(
        'error',
        'Report Preview Failed',
        err instanceof Error ? err.message : 'Unable to assemble report.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDataset?.id]);

  if (!activeDataset) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-obsidian-900">
        <FileText className="mx-auto h-10 w-10 text-slate-400" />
        <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
          Select a dataset to generate downloadable PDF, CSV, and JSON reports.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-obsidian-900 sm:flex-row sm:items-center">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Engineering Report Export — {activeDataset.name}
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Compiles dataset metadata, point counts, terrain statistics, AI detections, 3D reconstruction metrics, and measurements.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={loadPreview}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <a
            href={api.getReportDownloadUrl(activeDataset.id, 'pdf')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <Download className="h-3.5 w-3.5" />
            Export PDF
          </a>

          <a
            href={api.getReportDownloadUrl(activeDataset.id, 'csv')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export CSV
          </a>

          <a
            href={api.getReportDownloadUrl(activeDataset.id, 'json')}
            download={`${activeDataset.name.replace(/\s+/g, '_')}_report.json`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            <FileJson className="h-3.5 w-3.5" />
            Export JSON
          </a>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-obsidian-900">
        <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Structured Metadata Payload Preview
        </h4>
        <pre className="max-h-[480px] overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-xs text-slate-200">
          {reportJson
            ? JSON.stringify(reportJson, null, 2)
            : 'Loading report payload...'}
        </pre>
      </div>
    </div>
  );
}
