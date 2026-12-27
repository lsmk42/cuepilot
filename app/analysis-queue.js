export function getTracksToAnalyze(tracks, method) {
  const linkedTracks = tracks.filter((track) => track.file);
  return method === "local-ai"
    ? linkedTracks.filter((track) => !track.analysis)
    : linkedTracks;
}
