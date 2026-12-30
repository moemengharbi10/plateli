"""V5 end-to-end test in a real browser: opening hours in the header (desktop and phone), cash only, delivery zones,
the delivery workflow seen live by the customer (Reçue -> En préparation -> Prête -> En route with the estimate -> Livrée),
zones and hours in Paramètres, three admins in Notifications & Alertes.

Needs Python and Playwright:  pip install playwright && playwright install chromium
Start the local server first (npm start, in-memory database), then:
    ADMIN_PASSWORD=admin123 python tests/e2e_v5.py http://localhost:3000 [screenshot-folder]
"""
import asyncio, os, re, sys
from playwright.async_api import async_playwright, expect

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
SHOTS = sys.argv[2] if len(sys.argv) > 2 else None
PASSWORD = os.environ.get("ADMIN_PASSWORD", "admin123")
expect.set_options(timeout=20000)

async def shot(page, name, full=False):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        await page.screenshot(path=os.path.join(SHOTS, name + ".png"), full_page=full)

def ok(msg): print("  ok -", msg, flush=True)

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        errors = []
        cust_ctx = await browser.new_context(viewport={"width": 1280, "height": 860}, geolocation={"latitude": 36.8781, "longitude": 10.3247, "accuracy": 20}, permissions=["geolocation"])
        phone_ctx = await browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        admin_ctx = await browser.new_context(viewport={"width": 1366, "height": 900})
        cust, phone, admin = await cust_ctx.new_page(), await phone_ctx.new_page(), await admin_ctx.new_page()
        for pg in (cust, phone, admin):
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.on("console", lambda m: errors.append("CSP: " + m.text) if m.type == "error" and "Content Security Policy" in m.text else None)

        print("header: opening hours in the blue tiles, desktop and phone")
        await cust.goto(URL + "/")
        hours = cust.locator("#heroHours")
        await expect(hours).to_be_visible()
        await expect(hours).to_contain_text("09:00 – 00:00")
        await expect(hours).to_contain_text("Ouvert tous les jours")
        hb, h1 = await hours.bounding_box(), await cust.locator(".hero h1").bounding_box()
        assert hb["y"] + hb["height"] <= h1["y"] + 4, "the hours badge covers the PLATELI wordmark"
        assert await cust.locator("header.top").evaluate("e => e.getBoundingClientRect().bottom") <= hb["y"], "the badge sits under the navigation, in the tiles"
        await shot(cust, "v5-1-header-desktop")
        ok("« 09:00 – 00:00 | Ouvert tous les jours » above the PLATELI wordmark, under the navigation")
        await phone.goto(URL + "/")
        ph = phone.locator("#heroHours")
        await expect(ph).to_be_visible()
        pb = await ph.bounding_box()
        assert pb["x"] >= 0 and pb["x"] + pb["width"] <= 390, "the badge overflows the phone screen"
        assert await phone.evaluate("document.documentElement.scrollWidth <= innerWidth"), "horizontal scroll on the phone"
        await shot(phone, "v5-2-header-phone")
        ok("phone: the badge fits the screen, no horizontal scroll")
        await expect(cust.locator("#zonesFoot")).to_contain_text("Aouina · Le Kram")
        await expect(cust.locator("footer")).to_contain_text("paiement en espèces à la livraison")
        ok("footer lists the delivery areas and the cash payment")

        print("checkout: Beef Melt Bowl at 17,500 DT (price of 30/12/2026), cash only, zone required")
        await cust.locator('[data-pid="beef-melt-bowl"] [data-add]').click()
        sheet = cust.locator("#czDrawer")
        await expect(sheet).to_have_class(re.compile("open"))
        for c in ["riz|blanc", "fromage|mozzarella", "cuisson|huile"]:
            await sheet.locator(f'[data-sko="{c}"]').click()
        await expect(cust.locator("#czAdd")).to_contain_text("17,500 DT")
        await cust.locator("#czAdd").click()
        await cust.locator("#cartBtn").click()
        await expect(cust.locator("#cartSum")).to_contain_text("19,500 DT")  # 17.5 + 2 delivery
        await expect(cust.locator("[data-pay]")).to_have_count(0)
        await expect(cust.locator("#cartBody")).not_to_contain_text("Carte")
        await expect(cust.locator(".cash")).to_contain_text("Paiement en espèces à la livraison")
        await expect(cust.locator("#coZone option")).to_have_count(9)
        ok("17,500 DT in the sheet, 19,500 DT with delivery; no card choice; 8 zones offered")
        await cust.fill("#coName", "Client V5"); await cust.fill("#coPhone", "55 444 555"); await cust.fill("#coAddr", "Rue Habib Thameur 12, 2e étage")
        await cust.locator("#placeBtn").click()
        await expect(cust.locator("#coErr")).to_have_text("Choisis ta zone de livraison.")
        ok("no zone chosen: the order waits for it")
        await cust.select_option("#coZone", "la-marsa")
        await cust.locator("#coGeo").click()
        await expect(cust.locator("#coGeoMsg")).to_contain_text("Position ajoutée")
        await expect(cust.locator("#coZone")).to_have_value("la-marsa")  # kept when the cart is drawn again
        await shot(cust, "v5-3-checkout")
        await cust.locator("#placeBtn").click()
        await expect(cust).to_have_url(re.compile("#suivi"))
        await expect(cust.locator("#suiviWrap h2")).to_have_text("Commande reçue")
        await expect(cust.locator("#suiviWrap .eta")).to_have_text("Reçue")
        await expect(cust.locator("#suiviWrap")).not_to_contain_text("~35 min")
        await expect(cust.locator("#suiviWrap")).to_contain_text("Paiement : Espèces à la livraison")
        oid = (await cust.locator("#suiviWrap .tag").first.text_content()).strip()
        ok(f"order {oid} placed; no made-up delivery time before the rider leaves")

        print("admin: the workflow, seen live by the customer")
        await admin.goto(URL + "/#admin")
        await admin.fill("#pw", PASSWORD); await admin.locator("#loginBtn").click()
        await admin.locator('.aside [data-at="orders"]').click()
        card = admin.locator(".oc", has_text=oid)
        await expect(card).to_contain_text("La Marsa")
        await expect(card.locator("a", has_text="Position du client")).to_have_attribute("href", re.compile(r"google\.com/maps/search/\?api=1&query=36\.8781,10\.3247"))
        await expect(card).to_contain_text("Espèces à la livraison")
        await card.locator("[data-adv]").click()  # Passer à : En préparation
        await expect(cust.locator("#suiviWrap h2")).to_have_text("En préparation", timeout=15000)
        await expect(cust.locator("#suiviWrap")).to_contain_text("Ta commande est en cours de préparation.")
        ok("« En préparation » reaches the customer without reloading")
        await admin.locator(".oc", has_text=oid).locator("[data-ready]").click()
        dlg = admin.locator("#dlg2")
        await expect(dlg).to_contain_text("Envoyer le livreur · " + oid)
        await expect(dlg).to_contain_text("Jardins de Carthage")
        await expect(dlg).to_contain_text("Pas d'estimation Google Maps")  # no key on this local server
        await expect(cust.locator("#suiviWrap h2")).to_have_text("Commande prête", timeout=15000)
        ok("« Commande prête » shown to the customer; the departure waits for the admin's confirmation")
        await shot(admin, "v5-4-admin-dispatch")
        await dlg.locator('[data-dwin="15|20"]').click()
        await expect(admin.locator("#dspMin")).to_have_value("15")
        await admin.locator("#dspGo").click()
        await expect(dlg).not_to_be_visible()
        await expect(cust.locator("#suiviWrap h2")).to_have_text("En route", timeout=15000)
        await expect(cust.locator("#suiviWrap .eta")).to_have_text(re.compile(r"^~1[78] min$"))
        await expect(cust.locator("#suiviWrap")).to_contain_text(re.compile(r"Ta commande arrive dans environ 1[78] minutes\."))
        await expect(cust.locator("#suiviWrap .twin")).to_have_text(re.compile(r"Arrivée estimée entre \d\d:\d\d et \d\d:\d\d"))
        await expect(cust.locator(".tway")).to_contain_text("Jardins de Carthage")
        await expect(cust.locator(".tway")).to_contain_text("La Marsa — Rue Habib Thameur 12")
        await expect(cust.locator(".tsrc")).to_have_text("Estimation de l'équipe PLATELI.")
        await shot(cust, "v5-5-tracking-en-route", full=True)
        ok("« En route »: ~18 min, arrival window, departure and destination, estimate labelled as the team's")
        await expect(admin.locator(".oc", has_text=oid)).to_contain_text(re.compile(r"Arrivée \d\d:\d\d–\d\d:\d\d"))
        await admin.locator(".oc", has_text=oid).locator("[data-adv]").click()  # Marquer comme livrée
        await expect(cust.locator("#suiviWrap h2")).to_have_text("Livrée", timeout=15000)
        await expect(cust.locator("#suiviWrap .steps li.ok")).to_have_count(4)
        ok("« Livrée »: every step ticked, with its time")
        await admin.locator('[data-ot="history"]').click()
        await expect(admin.locator(".hrow", has_text=oid)).to_contain_text("Livrée")
        ok("the order stays in the history")

        print("admin: Paramètres (hours, zones) and Notifications (three admins)")
        await admin.locator('.aside [data-at="settings"]').click()
        await expect(admin.locator("#sOpen")).to_have_value("09:00"); await expect(admin.locator("#sClose")).to_have_value("00:00")
        await expect(admin.locator(".zedit")).to_have_count(8)
        await admin.locator("[data-zadd]").click()
        await admin.locator("#zN8").fill("La Soukra"); await admin.locator("#zA8").fill("25"); await admin.locator("#zB8").fill("35")
        await admin.locator("#saveZones").click()
        await expect(admin.locator(".zedit")).to_have_count(9, timeout=15000)
        await expect(admin.locator("#zN8")).to_have_value("La Soukra"); await expect(admin.locator("#zA8")).to_have_value("25")
        await shot(admin, "v5-6-admin-zones", full=True)
        await cust.goto(URL + "/"); await cust.locator("#cartBtn").click()
        await expect(cust.locator("#zonesFoot")).to_contain_text("La Soukra", timeout=20000)
        ok("a new zone added in Paramètres reaches the site")
        await admin.locator('.zedit:has(#zN8) [data-zdel]').click(); await admin.locator("#saveZones").click()
        await expect(admin.locator(".zedit")).to_have_count(8, timeout=15000)
        await admin.locator('.aside [data-at="notify"]').click()
        await expect(admin.locator(".nadmin")).to_have_count(3)
        await expect(admin.locator(".nadmin").nth(2).locator("input").first).to_have_value("Nada")
        if SHOTS: await admin.locator(".nadmin").first.locator("xpath=..").screenshot(path=os.path.join(SHOTS, "v5-7-admin-three-admins.png"))
        ok("three recipients in Notifications & Alertes, the third is Nada")

        await browser.close()
        if errors: raise SystemExit("page errors: " + " | ".join(errors))
        print("\nALL V5 BROWSER CHECKS PASSED")

asyncio.run(main())
