#!/usr/bin/env python3
"""Sao luu KiotViet (CHI DOC) ra JSON. Chay lai duoc, khong in ban ghi tho, khong in khoa.

Dung: python -I saoluu_kiotviet.py [thu_muc_dich]
Khoa lay luc chay tu server/mcp_servers.json (muc co secrets.retailer), khong ghi ra dau ca.
Chi dung GET va 1 lan POST xin token. Moi nhom luu vao <dich>/<nhom>.json, kem _doi_soat.json.
"""
import json, os, sys, time, urllib.request, urllib.parse, urllib.error

CFG = r"C:\Users\ductu\Documents\Codex\javis-os-new\server\mcp_servers.json"
OUT = sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\ductu\Documents\KiotViet-saoluu-2026-12-11"
PAGE = 100


def load_secrets():
    with open(CFG, encoding="utf-8") as f:
        cfg = json.load(f)
    for c in cfg.get("connections", []):
        s = c.get("secrets") or {}
        if "retailer" in s and "client_id" in s and "client_secret" in s:
            return s
    sys.exit("Khong thay muc KiotViet trong cau hinh")


S = load_secrets()
BASE = (S.get("base_url") or "https://public.kiotapi.com").rstrip("/")
_tok = {"v": None, "t": 0}


def token():
    if _tok["v"] and time.time() - _tok["t"] < 20 * 3600:
        return _tok["v"]
    data = urllib.parse.urlencode({
        "scopes": "PublicApi.Access", "grant_type": "client_credentials",
        "client_id": S["client_id"], "client_secret": S["client_secret"]}).encode()
    req = urllib.request.Request("https://id.kiotviet.vn/connect/token", data=data)
    with urllib.request.urlopen(req, timeout=60) as r:
        _tok["v"] = json.load(r)["access_token"]
    _tok["t"] = time.time()
    return _tok["v"]


def get(path, params, tries=6):
    url = BASE + path + "?" + urllib.parse.urlencode(params)
    for i in range(tries):
        req = urllib.request.Request(url, headers={
            "Retailer": S["retailer"], "Authorization": "Bearer " + token()})
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 401:
                _tok["v"] = None
            elif e.code in (403, 404):
                raise
            time.sleep(min(60, 2 ** i * 2) if e.code != 429 else 60)
        except Exception:
            time.sleep(min(60, 2 ** i * 2))
    raise RuntimeError("het so lan thu: " + path)


# (ten nhom, duong dan, cac bien the tham so, tham so chung)
GROUPS = [
    ("chi_nhanh", "/branches", [{}], {}),
    ("nhom_hang", "/categories", [{"hierachicalData": "false"}], {}),
    ("hang_hoa", "/products", [{}, {"isActive": "false"}],
     {"includeInventory": "true", "includePricebook": "true", "includeQuantity": "true",
      "includeSerials": "true", "includeBatchExpires": "true", "includeWarranties": "true"}),
    ("khach_hang", "/customers", [{}], {"includeRemoveIds": "false", "includeTotal": "true",
                                       "includeCustomerGroup": "true"}),
    ("nhom_khach_hang", "/customers/group", [{}], {}),
    ("nha_cung_cap", "/suppliers", [{}], {"includeTotal": "true"}),
    ("nhan_vien", "/users", [{}], {}),
    ("bang_gia", "/pricebooks", [{}], {}),
    ("dat_hang", "/orders", [{}, {"status": "3"}, {"status": "4"}], {}),
    ("hoa_don", "/invoices", [{}, {"status": "1"}, {"status": "3"}],
     {"includePayment": "true", "includeInvoiceDelivery": "true"}),
    ("tra_hang", "/returns", [{}], {}),
    ("nhap_hang", "/purchaseorders", [{}], {"includePayment": "true"}),
    ("tra_hang_nhap", "/PurchaseReturns", [{}], {}),
    ("chuyen_hang", "/transfers", [{}], {}),
    ("so_quy", "/cashflow", [{}], {"includeAccount": "true", "includeBranch": "true", "includeUser": "true"}),
    ("phieu_dat_coc_thu_khac", "/surcharges", [{}], {}),
    ("voucher", "/vouchers", [{}], {}),
    ("kenh_ban", "/salechannels", [{}], {}),
    ("thuong_hieu", "/trademark", [{}], {}),
    ("tai_khoan_ngan_hang", "/BankAccounts", [{}], {}),
    ("khuyen_mai", "/promotions", [{}], {}),
    ("phieu_kiem_kho", "/stocktakes", [{}], {}),
    ("san_xuat", "/manufacturings", [{}], {}),
    ("tai_san_ban_hang", "/settings", [{}], {}),
]


def fetch_group(path, variants, common):
    """Tra ve (danh_sach_theo_id, so_API_bao, loi). Phan trang bang currentItem."""
    seen, reported, err = {}, 0, None
    for v in variants:
        offset = 0
        while True:
            p = {"pageSize": PAGE, "currentItem": offset}
            p.update(common)
            p.update(v)
            try:
                r = get(path, p)
            except urllib.error.HTTPError as e:
                err = "HTTP %s" % e.code
                break
            except Exception as e:
                err = type(e).__name__
                break
            data = r.get("data") if isinstance(r, dict) else r
            if data is None:
                data = []
            if isinstance(r, dict) and isinstance(r.get("total"), int):
                reported = max(reported, r["total"])
            for it in data:
                k = it.get("id", it.get("Id")) if isinstance(it, dict) else json.dumps(it, sort_keys=True)
                seen[k] = it
            if len(data) < PAGE:
                break
            offset += PAGE
            if isinstance(r, dict) and isinstance(r.get("total"), int) and offset >= r["total"]:
                break
    return seen, reported, err


def main():
    os.makedirs(OUT, exist_ok=True)
    rows = []
    for name, path, variants, common in GROUPS:
        seen, reported, err = fetch_group(path, variants, common)
        items = list(seen.values())
        with open(os.path.join(OUT, name + ".json"), "w", encoding="utf-8") as f:
            json.dump(items, f, ensure_ascii=False)
        dates = [str(i.get(k))[:10] for i in items if isinstance(i, dict)
                 for k in ("purchaseDate", "returnDate", "transDate", "createdDate") if i.get(k)]
        row = {"nhom": name, "duong_dan": path, "api_bao": reported, "da_luu": len(items),
               "chenh_lech": reported - len(items), "tu_ngay": min(dates) if dates else None,
               "den_ngay": max(dates) if dates else None, "loi": err}
        rows.append(row)
        print(json.dumps(row, ensure_ascii=False))
    with open(os.path.join(OUT, "_doi_soat.json"), "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
