"""V6 end-to-end test in a real browser: the forfaits.
Section in the pack design, Creamy Steak only in SOLO Semaine, one delivery a day, payment before the start,
the customer's forfait page (change, postpone, live updates), the admin (Forfaits tab, cash received, production),
the day order on the board at 08:00 with the V5 workflow, read-only lookup by number + phone, the setting
« Forfaits affichés sur le site », and the phone layout.

Needs Python and Playwright:  pip install playwright && playwright install chromium
Start a fresh local server (in-memory database) whose clock the test can move:
    echo 0 > /tmp/plateli-clock
    PLATELI_TEST_CLOCK=/tmp/plateli-clock node --import ./tests/clock.mjs dev-server.mjs
then:
    ADMIN_PASSWORD=admin123 python tests/e2e_v6.py http://localhost:3000 /tmp/plateli-clock [screenshot-folder]
"""
import asyncio, datetime, os, re, sys, time
from playwright.async_api import async_playwright, expect

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
CLOCK = sys.argv[2] if len(sys.argv) > 2 else "/tmp/plateli-clock"
SHOTS = sys.argv[3] if len(sys.argv) > 3 else None
PASSWORD = os.environ.get("ADMIN_PASSWORD", "admin123")
TUNIS = datetime.timezone(datetime.timedelta(hours=1))  # no summer time in Tunisia
expect.set_options(timeout=20000)

async def shot(page, name, full=False):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        await page.screenshot(path=os.path.join(SHOTS, name + ".png"), full_page=full)

def ok(msg): print("  ok -", msg, flush=True)

async def main():
    # the test lives in Tunis time: today at 21:00, then tomorrow at 08:30 (within the 12 h of an admin session)
    today = datetime.datetime.now(TUNIS).date()
    now = datetime.datetime(today.year, today.month, today.day, 21, 0, tzinfo=TUNIS)
    target = now + datetime.timedelta(hours=11, minutes=30)
    def move_server_clock(to):
        with open(CLOCK, "w") as f: f.write(str(int((to - datetime.datetime.now(datetime.timezone.utc)).total_seconds() * 1000)))
    move_server_clock(now); time.sleep(0.4)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        errors = []
        cust_ctx = await browser.new_context(viewport={"width": 1280, "height": 860})
        admin_ctx = await browser.new_context(viewport={"width": 1366, "height": 900})
        for ctx in (cust_ctx, admin_ctx): await ctx.clock.install(time=now)
        cust, admin = await cust_ctx.new_page(), await admin_ctx.new_page()
        for pg in (cust, admin):
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.on("console", lambda m: errors.append("CSP: " + m.text) if m.type == "error" and "Content Security Policy" in m.text else None)

        print("site: the forfaits, in the same card design as the packs")
        await cust.goto(URL + "/")
        await expect(cust.locator("#nav a", has_text="Forfaits")).to_have_attribute("href", "#forfaits")
        await expect(cust.locator("#nav a", has_text="Personnalise")).to_have_count(0)  # V6.1: removed from the header
        await expect(cust.locator('.hero a[href="#compose"]')).to_have_text("Personnalise ton plat")  # the button stays
        await expect(cust.locator("#compose")).to_be_attached()
        sec = cust.locator("#forfaits")
        await expect(sec).to_be_visible()
        await expect(sec.locator(".packs .pack .tray .box .sleeve")).to_have_count(6)
        for name in ["SOLO Semaine", "DUO Semaine", "ATHLÈTE Semaine", "SOLO Mois", "DUO Mois", "ATHLÈTE Mois"]:
            await expect(sec.locator(".pack h3", has_text=name)).to_have_count(1)
        await expect(sec.locator(".fzrules")).to_contain_text("Une seule livraison par jour, même avec 3 plats")
        await expect(sec.locator(".fzrules")).to_contain_text("Paiement avant le début du forfait")
        await expect(sec.locator(".pack", has_text="SOLO Semaine")).to_contain_text("Le seul forfait avec le Creamy Steak Signature")
        for pct, n in (("−8 %", 1), ("−10 %", 2), ("−12 %", 3)):
            await expect(sec.locator(".sleeve b", has_text=pct)).to_have_count(n)
        await expect(cust.locator('[data-pid="golden-chicken-bowl"] [data-add]')).to_be_visible()  # the menu is still there
        await sec.scroll_into_view_if_needed(); await shot(cust, "v6-1-section")
        ok("6 forfaits (−8 %, −10 % ×2, −12 % ×3) in the pack design; one delivery a day and payment before the start are stated")

        print("composer: Creamy Steak only in SOLO Semaine; one delivery a day even with 3 dishes")
        await sec.locator('[data-fzplan="solo-semaine"]').click()
        drawer = cust.locator("#fzDrawer")
        await expect(drawer).to_have_class(re.compile("open"))
        await expect(drawer.locator('[data-fzsel="0|0"] option', has_text="Creamy Steak Signature")).to_have_count(1)
        await drawer.locator("[data-fzclose]").last.click()
        await sec.locator('[data-fzplan="athlete-mois"]').click()
        await expect(drawer.locator(".fzhead")).to_contain_text("une seule livraison par jour, même avec 3 plats")
        await expect(drawer.locator(".fzday")).to_have_count(6)  # a week repeated 4 times
        await expect(drawer.locator(".fzday").first.locator("select[data-fzsel]")).to_have_count(3)
        await expect(drawer.locator('[data-fzsel="0|0"] option', has_text="Creamy Steak")).to_have_count(0)
        await expect(drawer.locator('[data-fzsel="0|0"] option', has_text="Coca-Cola")).to_have_count(0)
        await expect(drawer.locator('[data-fzsel="0|0"] option', has_text="Power Shake")).to_have_count(1)
        await drawer.locator("[data-fzclose]").last.click()
        ok("SOLO Semaine offers the Creamy Steak; ATHLÈTE Mois: 3 dishes a day, one delivery, no Creamy Steak, no soda")

        print("customer: DUO Semaine, price shown before sending, paid before the start")
        await sec.locator('[data-fzplan="duo-semaine"]').click()
        await expect(drawer.locator('[data-fzsel="0|0"] option', has_text="Creamy Steak")).to_have_count(0)
        await drawer.locator('[data-fzsel="0|0"]').select_option("golden-chicken-bowl")
        await drawer.locator('[data-fzsel="0|1"]').select_option("classic-caesar")
        await drawer.locator("[data-fzcopy]").click()
        summ = cust.locator("#fzSum")
        # (15,700 × 0,9 + 13,500 × 0,9) × 6 = 157,680 + 6 deliveries × 2,000 = 169,680 (prices of 30/12/2026)
        await expect(summ).to_contain_text("157,680 DT"); await expect(summ).to_contain_text("12,000 DT")
        await expect(summ.locator(".tot")).to_contain_text("À payer avant le début")
        await expect(summ.locator(".tot")).to_contain_text("169,680 DT")
        await expect(summ.locator(".fzsave")).to_contain_text("29,520 DT")
        await expect(drawer.locator(".cash")).to_contain_text("Paiement en espèces avant le début du forfait")
        await drawer.locator("#fzName").fill("Client Forfait"); await drawer.locator("#fzPhone").fill("55 222 333")
        await drawer.locator("#fzAddr").fill("Rue du Lac Turkana 8, Les Berges du Lac")
        await drawer.locator("#fzSend").click()
        await expect(cust.locator("#fzErr")).to_have_text("Choisis ta zone de livraison.")
        await drawer.locator("#fzZone").select_option("aouina")
        await shot(cust, "v6-2-composer")
        await drawer.locator("#fzSend").click()
        page = cust.locator("#forfaitWrap")
        await expect(cust.locator("#forfaitView")).to_be_visible()
        await expect(page.locator(".fzst")).to_have_text("En attente de paiement")
        await expect(page).to_contain_text("À payer en espèces avant le début : 169,680 DT")
        await expect(page.locator(".fzdays li")).to_have_count(6)
        fid = (await page.locator(".tag").first.text_content()).strip()
        assert re.fullmatch(r"F-\d{4}", fid), fid
        ok(f"169,680 DT shown before sending (−10 %, 6 deliveries for 12 dishes); {fid} « En attente de paiement »")

        print("customer: change a day, postpone a day")
        await page.locator('[data-fzchg="1"]').click()
        await page.locator('[data-fzesel="1"]').select_option("mediterranean-pasta-bowl")
        await expect(page.locator(".fzedit")).to_contain_text("Ton total augmente de 1,080 DT.")
        await page.locator("[data-fzesave]").click()
        await expect(page.locator(".fzdays li").nth(1)).to_contain_text("Mediterranean Pasta Bowl")
        await expect(page.locator(".lines")).to_contain_text("170,760 DT")
        last_before = (await page.locator(".fzdays li").nth(5).locator(".fzd b").text_content())
        await page.locator('[data-fzpost="5"]').click()
        await expect(cust.locator("#dlg2")).to_contain_text("Reporter le")
        await cust.locator('#dlg2 [data-cf="1"]').click()
        await expect(page).to_contain_text("Reports : 1 / 2")
        await expect(page.locator(".fzdays li").nth(5)).to_contain_text("reporté")
        assert (await page.locator(".fzdays li").nth(5).locator(".fzd b").text_content()) != last_before
        await shot(cust, "v6-3-forfait-page", full=True)
        ok("day 2 changed (+1,080 DT, total 170,760 DT); day 6 postponed after the last day (1 / 2)")

        print("admin: Forfaits tab, cash received before the start")
        await admin.goto(URL + "/#admin")
        await admin.fill("#pw", PASSWORD); await admin.locator("#loginBtn").click()
        await expect(admin.locator("#fzBadge")).to_have_text("1")
        await admin.locator('.aside [data-at="forfaits"]').click()
        await expect(admin.locator("#amain h1")).to_have_text("Forfaits")
        card = admin.locator(".oc", has_text=fid)
        await expect(card).to_contain_text("En attente de paiement"); await expect(card).to_contain_text("DUO Semaine")
        await expect(card).to_contain_text("Client Forfait"); await expect(card).to_contain_text("Aouina")
        await expect(card).to_contain_text("170,760 DT · à encaisser en espèces avant le début")
        await card.locator("[data-fzdet]").click()
        await expect(admin.locator("#dlg")).to_contain_text("Mediterranean Pasta Bowl")
        await expect(admin.locator("#dlg")).to_contain_text("Total 170,760 DT")
        await admin.locator("#dlg [data-dlg-close]").first.click()
        await shot(admin, "v6-4-admin-forfaits", full=True)
        await card.locator("[data-fzpay]").click()
        await expect(admin.locator("#dlg2")).to_contain_text("170,760 DT")
        await admin.locator('#dlg2 [data-cf="1"]').click()
        await expect(admin.locator('[data-fzt="live"]')).to_contain_text("En cours (1)")
        await expect(admin.locator("#fzBadge")).to_be_hidden()
        await expect(page.locator(".fzst")).to_have_text("En cours", timeout=25000)
        await expect(page).to_contain_text("Payé · 0 / 6 livraisons faites")
        ok("cash received in the admin: the forfait is « En cours », and the customer sees it without reloading")

        print("08:30 on the first day: the order of the day is on the board, already paid")
        await expect(page.locator(".fzdays li").first).to_contain_text(target.strftime("%d/%m"))
        move_server_clock(target)
        for pg in (cust, admin): await pg.clock.set_system_time(target)
        time.sleep(0.4)
        await admin.locator('.aside [data-at="orders"]').click()
        oc = admin.locator(".oc", has_text=fid)
        await expect(oc).to_contain_text(f"Forfait {fid} · jour 1/6", timeout=30000)
        await expect(oc).to_contain_text("Payé (forfait)")
        await expect(oc).to_contain_text("Golden Chicken Bowl")
        await shot(admin, "v6-5-admin-board-day1")
        oid = (await oc.locator(".ohead b").first.text_content()).strip()
        ok(f"{oid} created at 08:00 for day 1/6: « Payé (forfait) », nothing to collect")

        print("the V5 workflow on the day order, seen on the forfait page")
        await oc.locator("[data-adv]").click()
        await expect(page.locator(".fzdays li").first).to_contain_text("En préparation", timeout=20000)
        await admin.locator(".oc", has_text=oid).locator("[data-ready]").click()
        await admin.locator('#dlg2 [data-dwin="15|20"]').click()
        await admin.locator("#dspGo").click()
        await expect(admin.locator("#dlg2")).not_to_be_visible()
        await expect(page.locator(".fzdays li").first).to_contain_text("En route", timeout=20000)
        await admin.locator(".oc", has_text=oid).locator("[data-adv]").click()
        await expect(page.locator(".fzdays li").first).to_contain_text("Livrée", timeout=20000)
        await expect(page).to_contain_text("Payé · 1 / 6 livraisons faites")
        await page.locator(".fzdays li").first.locator("[data-fztrack]").click()
        await expect(cust.locator("#suiviWrap h2")).to_have_text("Livrée")
        await expect(cust.locator("#suiviWrap")).to_contain_text("Déjà payé avec ton forfait")
        await expect(cust.locator("#suiviWrap")).to_contain_text(f"Forfait {fid} · jour 1/6")
        await shot(cust, "v6-6-tracking-day1", full=True)
        ok("Reçue → En préparation → En route → Livrée on the forfait page; tracking says « Déjà payé avec ton forfait »")

        print("lookup on another phone: number + phone = read only")
        other = await (await browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)).new_page()
        other.on("pageerror", lambda e: errors.append(str(e)))
        await other.goto(URL + "/#forfait")
        await other.locator("#fzFindIn").fill(fid); await other.locator("#fzFindPhone").fill("55222333")
        await other.locator("[data-fzfind]").click()
        await expect(other.locator("#forfaitWrap .fzdays li")).to_have_count(6)
        await expect(other.locator("#forfaitWrap")).to_contain_text("Lecture seule")
        await expect(other.locator("#forfaitWrap [data-fzchg]")).to_have_count(0)
        await expect(other.locator("#forfaitWrap")).not_to_contain_text("Rue du Lac Turkana")
        assert await other.evaluate("document.documentElement.scrollWidth <= innerWidth"), "horizontal scroll on the phone (forfait page)"
        await shot(other, "v6-7-phone-readonly", full=True)
        await other.goto(URL + "/#forfaits")
        await other.locator('[data-fzplan="athlete-semaine"]').click()
        await expect(other.locator("#fzDrawer")).to_have_class(re.compile("open"))
        await other.wait_for_timeout(600)  # the panel slides in
        assert await other.evaluate("document.documentElement.scrollWidth <= innerWidth"), "horizontal scroll on the phone (composer)"
        await shot(other, "v6-8-phone-composer")
        ok("another phone finds the forfait read only (no change, no address); phone layout without horizontal scroll")

        print("V6.1 Disponibilité: each forfait DISPONIBLE / INDISPONIBLE, in cascade under « Forfaits sur le site »")
        await admin.locator('.aside [data-at="avail"]').click()
        tree = admin.locator(".fzav")
        await expect(tree.locator("[data-fzmaster]")).to_have_text("AFFICHÉS")
        await expect(tree.locator(".fzgrp")).to_have_count(2)
        await expect(tree.locator("[data-fzav]")).to_have_count(6)
        await expect(tree.locator('.fzgrp', has_text="Semaine").locator("[data-fzav]")).to_have_count(3)
        await shot(admin, "v6-9-admin-cascade", full=True)
        await tree.locator('[data-fzav="duo-semaine"]').click()
        await expect(tree.locator('[data-fzav="duo-semaine"]')).to_have_text("INDISPONIBLE")
        await expect(tree.locator("h3")).to_contain_text("1 indisponible")
        await cust.goto(URL + "/#forfaits")
        duo = cust.locator("#forfaits .pack", has_text="DUO Semaine")
        await expect(duo.locator(".soldout")).to_have_text("INDISPONIBLE", timeout=20000)
        await expect(duo.locator("button")).to_be_disabled()
        await expect(duo.locator("button")).to_have_text("Pas disponible pour le moment")
        await expect(cust.locator('#forfaits [data-fzplan="duo-mois"]')).to_be_enabled()
        await duo.scroll_into_view_if_needed(); await shot(cust, "v6-10-site-unavailable")
        await tree.locator("[data-fzmaster]").click()
        await expect(tree.locator("[data-fzmaster]")).to_have_text("MASQUÉS")
        await expect(cust.locator("#forfaits")).to_be_hidden(timeout=20000)
        await tree.locator("[data-fzmaster]").click()
        await expect(cust.locator("#forfaits")).to_be_visible(timeout=20000)
        await expect(duo.locator(".soldout")).to_have_count(1)  # the choice is kept under the main switch
        await tree.locator('[data-fzav="duo-semaine"]').click()
        await expect(cust.locator('#forfaits [data-fzplan="duo-semaine"]')).to_be_enabled(timeout=20000)
        await admin.locator('.aside [data-at="forfaits"]').click()
        await expect(admin.locator(".fzav [data-fzav]")).to_have_count(6)  # the same cascade in the Forfaits tab
        ok("DUO Semaine INDISPONIBLE: greyed on the site, cannot be composed, the others stay; main switch hides all and keeps the choices")

        print("Paramètres: « Forfaits affichés sur le site »")
        await admin.locator('.aside [data-at="settings"]').click()
        await expect(admin.locator("#sFz")).to_be_checked()
        await admin.locator("#sFz").uncheck(); await admin.locator("#saveSet").click()
        await cust.goto(URL + "/")
        await expect(cust.locator("#forfaits")).to_be_hidden(timeout=20000)
        await expect(cust.locator("#nav a", has_text="Forfaits")).to_have_count(0)
        await admin.locator("#sFz").check(); await admin.locator("#saveSet").click()
        await cust.goto(URL + "/")
        await expect(cust.locator("#forfaits")).to_be_visible(timeout=20000)
        ok("unticked: the section and its link leave the site; ticked again: back")

        await browser.close()
        if errors: raise SystemExit("page errors: " + " | ".join(errors))
        print("\nALL V6 BROWSER CHECKS PASSED")

asyncio.run(main())
