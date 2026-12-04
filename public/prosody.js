/**
 * Extracts acoustic prosody metrics (pitch variation, energy dynamics, speaking ratio,
 * and monotone windows) directly from audio samples in the browser via Web Audio API.
 */
export async function extractProsodyMetrics(audioBlob) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await audioBlob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const sampleRate = audioBuffer.sampleRate;
    const channelData = audioBuffer.getChannelData(0);
    const durationSec = Number(audioBuffer.duration.toFixed(2));

    const frameSize = Math.floor(sampleRate * 0.04); // 40ms
    const hopSize = Math.floor(sampleRate * 0.02); // 20ms

    const voicedFrames = [];
    const rmsDbFrames = [];
    let voicedCount = 0;
    let totalFrames = 0;

    for (let start = 0; start + frameSize <= channelData.length; start += hopSize) {
      totalFrames++;
      let sumSq = 0;
      for (let i = 0; i < frameSize; i++) {
        const s = channelData[start + i];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / frameSize);
      const db = 20 * Math.log10(Math.max(rms, 1e-6));
      const timeSec = start / sampleRate;
      rmsDbFrames.push({ timeSec, db });

      // Skip silence/noise frames below ~-42 dB
      if (rms < 0.008) continue;
      voicedCount++;

      const pitchHz = estimatePitchHz(channelData, start, frameSize, sampleRate);
      if (pitchHz !== null) {
        voicedFrames.push({ timeSec, pitchHz, db });
      }
    }

    const pitches = voicedFrames.map((f) => f.pitchHz);
    const pitchMeanHz = pitches.length ? mean(pitches) : null;
    const pitchStdHz = pitches.length > 2 ? stdDev(pitches, pitchMeanHz) : null;
    const pitchRangeHz =
      pitches.length > 2
        ? percentile(pitches, 0.9) - percentile(pitches, 0.1)
        : null;

    const activeDb = rmsDbFrames.filter((f) => f.db > -45).map((f) => f.db);
    const energyVarianceDb =
      activeDb.length > 2 ? stdDev(activeDb, mean(activeDb)) : null;

    // Detect 2.5s monotone windows where voiced pitch std dev < 11 Hz
    const monotoneWindows = [];
    const windowSec = 2.5;
    for (let t = 0; t + windowSec <= durationSec; t += 2.0) {
      const winPitches = voicedFrames
        .filter((f) => f.timeSec >= t && f.timeSec < t + windowSec)
        .map((f) => f.pitchHz);
      if (winPitches.length >= 12) {
        const m = mean(winPitches);
        const s = stdDev(winPitches, m);
        if (s < 11) {
          monotoneWindows.push({
            start: Number(t.toFixed(1)),
            end: Number((t + windowSec).toFixed(1)),
            value: Number(s.toFixed(1))
          });
        }
      }
    }

    // Detect 2.5s low-energy windows relative to speaker's active mean
    const lowEnergyWindows = [];
    if (activeDb.length > 10) {
      const avgDb = mean(activeDb);
      for (let t = 0; t + windowSec <= durationSec; t += 2.5) {
        const winDb = rmsDbFrames
          .filter((f) => f.timeSec >= t && f.timeSec < t + windowSec && f.db > -55)
          .map((f) => f.db);
        if (winDb.length >= 10) {
          const winMean = mean(winDb);
          if (winMean < avgDb - 9) {
            lowEnergyWindows.push({
              start: Number(t.toFixed(1)),
              end: Number((t + windowSec).toFixed(1)),
              value: Number(winMean.toFixed(1))
            });
          }
        }
      }
    }

    return {
      durationSec,
      pitchMeanHz: pitchMeanHz !== null ? Number(pitchMeanHz.toFixed(1)) : null,
      pitchStdHz: pitchStdHz !== null ? Number(pitchStdHz.toFixed(1)) : null,
      pitchRangeHz: pitchRangeHz !== null ? Number(pitchRangeHz.toFixed(1)) : null,
      monotoneWindows: monotoneWindows.slice(0, 6),
      energyVarianceDb:
        energyVarianceDb !== null ? Number(energyVarianceDb.toFixed(1)) : null,
      lowEnergyWindows: lowEnergyWindows.slice(0, 6),
      speakingRatio:
        totalFrames > 0 ? Number((voicedCount / totalFrames).toFixed(2)) : null
    };
  } catch {
    return null;
  } finally {
    await ctx.close().catch(() => {});
  }
}

function estimatePitchHz(samples, offset, size, sampleRate) {
  const minLag = Math.floor(sampleRate / 380); // 380 Hz max
  const maxLag = Math.min(Math.floor(sampleRate / 75), size - 1); // 75 Hz min
  if (maxLag <= minLag) return null;

  let bestLag = -1;
  let bestCorr = 0;

  let energy0 = 0;
  for (let i = 0; i < size - maxLag; i++) {
    const v = samples[offset + i];
    energy0 += v * v;
  }
  if (energy0 <= 1e-8) return null;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let cross = 0;
    let energyLag = 0;
    for (let i = 0; i < size - maxLag; i++) {
      const a = samples[offset + i];
      const b = samples[offset + i + lag];
      cross += a * b;
      energyLag += b * b;
    }
    const denom = Math.sqrt(energy0 * energyLag);
    const corr = denom > 0 ? cross / denom : 0;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  if (bestLag === -1 || bestCorr < 0.62) return null;
  return sampleRate / bestLag;
}

function mean(arr) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stdDev(arr, avg) {
  const variance =
    arr.reduce((acc, val) => acc + (val - avg) * (val - avg), 0) / arr.length;
  return Math.sqrt(variance);
}

function percentile(arr, p) {
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
  return sorted[idx];
}
