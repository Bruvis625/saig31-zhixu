"""Read one self-contained report on stdin. Only PDF bytes may go to stdout."""
import os, sys
from playwright.sync_api import sync_playwright, Error


def launch(playwright):
    if os.environ.get("SAIG_CHROMIUM"):
        return playwright.chromium.launch(executable_path=os.environ["SAIG_CHROMIUM"],timeout=9000)
    for channel in ("chrome", "msedge", None):
        try:
            return playwright.chromium.launch(channel=channel, timeout=7000)
        except Error:
            continue
    raise RuntimeError("No compatible browser")


def main():
    html = sys.stdin.buffer.read().decode("utf-8")
    with sync_playwright() as playwright:
        browser = launch(playwright)
        try:
            page = browser.new_page(java_script_enabled=False, offline=True)
            page.set_content(html, timeout=10000)
            result = page.pdf(format="A4", print_background=True, prefer_css_page_size=True,
                              tagged=True, outline=True)
        finally:
            browser.close()
    sys.stdout.buffer.write(result)


if __name__ == "__main__":
    main()
