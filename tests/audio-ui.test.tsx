import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as service from "@/services/audioCheck";
import { AudioCheck } from "@/components/controls/AudioCheck";
vi.mock("@/services/audioCheck", () => ({
  supportsAudioCheck: vi.fn(() => true),
  supportsOutputChoice: vi.fn(() => true),
  chooseTestOutput: vi.fn(),
  AudioCheck: class {
    stop = vi.fn();
    play = vi.fn(async () => true);
    setVolume = vi.fn();
  },
}));
beforeEach(() => {
  vi.mocked(service.supportsAudioCheck).mockReturnValue(true);
  vi.mocked(service.supportsOutputChoice).mockReturnValue(true);
});
it("does not ask for output permission automatically and keeps output after cancellation", async () => {
  vi.mocked(service.chooseTestOutput).mockResolvedValue({
    deviceId: "test-output",
    label: "Test headphones",
  } as MediaDeviceInfo);
  render(<AudioCheck />);
  expect(service.chooseTestOutput).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Choose test output" }));
  expect(await screen.findByText("Test headphones")).toBeInTheDocument();
  vi.mocked(service.chooseTestOutput).mockRejectedValue(
    new DOMException("denied", "NotAllowedError"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Choose test output" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Previous output kept",
  );
  expect(screen.getByText("Test headphones")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Use system default" }));
  await waitFor(() =>
    expect(screen.getByText("System default")).toBeInTheDocument(),
  );
});
it("clearly disables playback when Web Audio is unavailable", () => {
  vi.mocked(service.supportsAudioCheck).mockReturnValue(false);
  vi.mocked(service.supportsOutputChoice).mockReturnValue(false);
  render(<AudioCheck />);
  expect(screen.getByRole("button", { name: "Test left" })).toBeDisabled();
  expect(screen.getByRole("slider")).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: "Choose test output" }),
  ).not.toBeInTheDocument();
  expect(screen.getByText(/Web Audio is unavailable/)).toBeInTheDocument();
});
