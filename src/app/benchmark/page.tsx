import type { Metadata } from "next";
import { BenchmarkLab } from "@/components/benchmark/lab";
import "./benchmark.css";

export const metadata: Metadata = {
  title: "Benchmark Lab · Pinocchio",
  description:
    "Inspect how Pinocchio’s evaluation engines perform on labeled test cases.",
};

export default function BenchmarkPage() {
  return <BenchmarkLab />;
}
