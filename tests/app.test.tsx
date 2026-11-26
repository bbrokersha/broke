vi.mock("@/components/lab/DeviceViewer", () => ({ default: () => null }));
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "@/app/App";
import { useDevices } from "@/stores/devices";
import * as browser from "@/services/browser";
import type { Device, Snapshot } from "@/types/device";
const snapshot = (devices: Device[] = []): Snapshot => ({
  devices,
  integrations: [],
  demo: false,
});
const output: Device = {
  id: "audio:1",
  name: "USB audio output",
  manufacturer: null,
  model: null,
  category: "audio_output",
  vendorId: null,
  productId: null,
  connection: null,
  connected: true,
  source: "browser_audio",
  capabilities: [],
};
beforeEach(() => {
  window.history.replaceState({}, "", "/");
  useDevices.setState({
    ...snapshot(),
    busy: false,
    error: null,
    selectedId: null,
  });
  vi.spyOn(browser, "discoverBrowser").mockResolvedValue(snapshot());
});
it("shows exactly three category choices and no dashboard or navigation", () => {
  render(<App />);
  expect(screen.getAllByRole("button")).toHaveLength(3);
  for (const name of ["Choose headphones", "Choose mouse", "Choose keyboard"])
    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  expect(screen.queryByText("Overview")).not.toBeInTheDocument();
  expect(browser.discoverBrowser).not.toHaveBeenCalled();
});
it("only discovers after choosing a category and explains an empty result", async () => {
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Choose mouse" }));
  expect(
    await screen.findByText("No available devices yet."),
  ).toBeInTheDocument();
  expect(browser.discoverBrowser).toHaveBeenCalled();
  expect(screen.queryByRole("slider")).not.toBeInTheDocument();
});
it("lists actual audio outputs without inventing headphones or microphones", async () => {
  vi.mocked(browser.discoverBrowser).mockResolvedValue(
    snapshot([
      output,
      {
        ...output,
        id: "mic",
        name: "Private microphone",
        category: "microphone",
      },
    ]),
  );
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Choose headphones" }));
  expect(await screen.findByText("USB audio output")).toBeInTheDocument();
  expect(screen.queryByText("Private microphone")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /USB audio output/ }));
  expect(
    screen.getByText("Selected in BROKE. Device settings are unchanged."),
  ).toBeInTheDocument();
});
it("returns with Escape and restores focus to the original choice", async () => {
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Choose keyboard" }));
  await screen.findByText("No available devices yet.");
  fireEvent.keyDown(window, { key: "Escape" });
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Choose keyboard" }),
    ).toHaveFocus(),
  );
});
it("shows errors and clears busy state when discovery fails", async () => {
  vi.mocked(browser.discoverBrowser).mockRejectedValue(
    new Error("Browser access denied"),
  );
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Choose mouse" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Browser access denied",
  );
  expect(useDevices.getState().busy).toBe(false);
});
it("drops the selected device when it disconnects", async () => {
  vi.mocked(browser.discoverBrowser).mockResolvedValue(snapshot([output]));
  await useDevices.getState().refresh();
  useDevices.getState().select(output.id);
  expect(useDevices.getState().selectedId).toBe(output.id);
  vi.mocked(browser.discoverBrowser).mockResolvedValue(snapshot());
  await useDevices.getState().refresh();
  expect(useDevices.getState().selectedId).toBeNull();
});
