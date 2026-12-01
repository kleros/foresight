import { useState } from "react";

import { Button, FileUploader } from "@kleros/ui-components-library";
import clsx from "clsx";

import { Dialog } from "@/components/ui/Dialog";
import LightButton from "@/components/ui/LightButton";

import DownloadIcon from "@/assets/svg/download.svg";
import UploadIcon from "@/assets/svg/upload.svg";

import { fileStamp } from "@/utils/date";
import { downloadTextFile } from "@/utils/download";
import { successToast } from "@/utils/toast";

import { LINK } from "./EstimateActions";
import { useEstimateStore } from "../stores/estimateStore";
import {
  GROUP_CSV_COLUMNS,
  parseGroupEstimateCsv,
  serializeGroupEstimateCsv,
  type CsvQuestion,
} from "../utils/estimateCsv";
import { selectedEstimates } from "../utils/estimates";

export interface GroupCsvQuestion extends CsvQuestion {
  /** Keyed by lowercase child market. */
  marketEstimates: Readonly<Record<string, number | undefined>>;
}

interface GroupEstimateCsvProps {
  questions: GroupCsvQuestion[];
  /** The creator's plural noun, already lowercased. */
  noun: string;
  isDisabled?: boolean;
}

/** Upload, export and reset of every question's estimates, as one CSV with a question column. */
export function GroupEstimateCsv({ questions, noun, isDisabled }: GroupEstimateCsvProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [file, setFile] = useState<File>();
  const [error, setError] = useState<string>();
  const stored = useEstimateStore((state) => state.estimates);
  const setEstimate = useEstimateStore((state) => state.setEstimate);
  const clearEstimate = useEstimateStore((state) => state.clearEstimate);
  const resetEstimates = useEstimateStore((state) => state.resetEstimates);

  const estimatesOf = (parentMarket: string) => stored[parentMarket.toLowerCase()] ?? {};
  const selected = questions.flatMap((question) =>
    selectedEstimates(question.scales, estimatesOf(question.parentMarket), question.marketEstimates).map(
      ({ scale, value }) => ({ question: question.question, name: scale.name, estimate: value }),
    ),
  );
  const templateRows = questions.flatMap((question) =>
    question.scales.map((scale) => ({
      question: question.question,
      name: scale.name,
      estimate: estimatesOf(question.parentMarket)[scale.market.toLowerCase()] ?? null,
    })),
  );

  const close = () => {
    setIsOpen(false);
    setFile(undefined);
    setError(undefined);
  };

  const load = async () => {
    if (!file) return;
    try {
      for (const { parentMarket, scale, value } of parseGroupEstimateCsv(await file.text(), questions)) {
        if (value === null) continue;
        const market = questions.find((question) => question.parentMarket === parentMarket)?.marketEstimates;
        // a row at the market's own number is no prediction, same as the slider left there
        if (value === market?.[scale.market.toLowerCase()]) clearEstimate(parentMarket, scale.market);
        else setEstimate(parentMarket, scale.market, value);
      }
      successToast("Estimates loaded.");
      close();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "This file could not be read.");
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <LightButton
        small
        text="Upload estimates (CSV)"
        isDisabled={isDisabled}
        onPress={() => setIsOpen(true)}
        className={clsx(LINK, "flex-row-reverse")}
        icon={<UploadIcon className="[&_path]:fill-fs-text-accent! ml-2" />}
      />
      {selected.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <LightButton
            small
            text="Export estimates"
            onPress={() =>
              downloadTextFile(
                `estimates-${fileStamp(new Date())}.csv`,
                serializeGroupEstimateCsv(selected),
                "text/csv",
              )
            }
            className={clsx(LINK, "flex-row-reverse")}
            icon={<DownloadIcon className="[&_path]:fill-fs-text-accent! ml-2" />}
          />
          <LightButton
            small
            text="Reset estimates"
            isDisabled={isDisabled}
            onPress={() => {
              for (const question of questions) resetEstimates(question.parentMarket);
            }}
            className={LINK}
          />
        </div>
      ) : null}
      <Dialog
        isOpen={isOpen}
        onClose={close}
        title="Upload estimates (CSV)"
        hint="Each row is a question, a name and your estimate for it."
        className="w-full md:w-162"
      >
        <div className="bg-fs-surface-tint rounded-fs flex flex-col gap-2 px-4 pt-3 pb-4">
          <h3 className="text-fs-text-primary text-sm">Required columns</h3>
          <pre className="border-fs-border rounded-fs bg-fs-surface text-fs-text-primary overflow-x-auto border p-4 text-sm">
            <span className="text-fs-text-secondary">{GROUP_CSV_COLUMNS.join(",")}</span>
            {templateRows.slice(0, 2).map((row) => `\n"${row.question}",${row.name},${row.estimate ?? ""}`)}
            {templateRows.length > 2 ? <span className="text-fs-text-secondary">{"\n…"}</span> : null}
          </pre>
          <p className="text-fs-text-primary text-sm">
            Questions and names must match the {noun} on this page. An estimate outside its range is refused.
          </p>
        </div>

        <LightButton
          small
          text="Download CSV template"
          className="self-start p-0 [&_.button-text]:text-fs-accent [&_.button-text]:text-sm [&_.button-text]:font-normal"
          onPress={() =>
            downloadTextFile("estimates-template.csv", serializeGroupEstimateCsv(templateRows), "text/csv")
          }
        />

        <FileUploader
          className="w-full [&_small]:top-0 [&_small]:text-sm"
          callback={(chosen) => {
            setError(undefined);
            setFile(chosen);
          }}
          acceptedFileTypes={[".csv", "text/csv"]}
          selectedFile={file}
          msg={error ?? "A .csv file with the columns above"}
          variant={error ? "error" : "info"}
        />

        <div className="flex w-full flex-row justify-center gap-3.5 max-md:flex-col-reverse">
          <Button text="Close" variant="secondary" onPress={close} />
          <Button text="Load estimates" isDisabled={!file} onPress={() => void load()} />
        </div>
      </Dialog>
    </div>
  );
}
