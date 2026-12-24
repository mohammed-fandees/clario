export type {
  AnalysisResult,
  CallSite,
  EdgeDraft,
  LanguageAdapter,
  ModuleLinks,
  Position,
  ProjectInput,
  ValueRef,
} from './adapter.ts';
export { type Coverage, coverage } from './derive/coverage.ts';
export { type Derived, type DeriveOptions, derive } from './derive/derive.ts';
export { type ActionInfo, type FeatureRule, groupFeatures } from './derive/features.ts';
export { type ChangedSpan, type ImpactResult, impact } from './derive/impact.ts';
export { type ActionSlice, findUtilities, type NoiseOptions } from './derive/noise.ts';
export {
  FOLLOWED_EDGE_KINDS,
  indexForSlicing,
  type Slice,
  type SliceIndex,
  type SliceOptions,
  sliceFrom,
} from './derive/slice.ts';
export type {
  DetectedEntry,
  DetectInput,
  EntryDetector,
  PackageInfo,
  Trigger,
} from './detector.ts';
export { assembleGraph, type Graph, GraphError } from './graph.ts';
