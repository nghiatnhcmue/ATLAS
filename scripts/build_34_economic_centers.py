import json, sys
sys.stdout.reconfigure(encoding='utf-8')

CAPITALS = {
    "Cao Bằng": [106.257, 22.666],
    "Tuyên Quang": [105.215, 21.823],
    "Lào Cai": [103.966, 22.485],
    "Thái Nguyên": [105.844, 21.594],
    "Lạng Sơn": [106.761, 21.853],
    "Phú Thọ": [105.398, 21.322],
    "Điện Biên": [103.016, 21.385],
    "Lai Châu": [103.465, 22.396],
    "Sơn La": [103.914, 21.328],
    "Hà Nội": [105.854, 21.028],
    "Bắc Ninh": [106.076, 21.186],
    "Quảng Ninh": [107.073, 20.950],
    "Hải Phòng": [106.688, 20.844],
    "Hưng Yên": [106.051, 20.646],
    "Ninh Bình": [105.975, 20.254],
    "Thanh Hoá": [105.785, 19.807],
    "Nghệ An": [105.681, 18.673],
    "Hà Tĩnh": [105.906, 18.343],
    "Quảng Trị": [107.185, 16.750],
    "Huế": [107.590, 16.463],
    "Đà Nẵng": [108.202, 16.054],
    "Quảng Ngãi": [108.796, 15.120],
    "Khánh Hoà": [109.196, 12.238],
    "Gia Lai": [108.000, 13.983],
    "Đắk Lắk": [108.038, 12.667],
    "Lâm Đồng": [108.458, 11.940],
    "Tây Ninh": [106.098, 11.310],
    "Thành phố Đồng Nai": [106.836, 10.957],
    "Thành phố Hồ Chí Minh": [106.629, 10.823],
    "Vĩnh Long": [105.972, 10.253],
    "Đồng Tháp": [105.631, 10.453],
    "An Giang": [105.437, 10.370],
    "Cần Thơ": [105.784, 10.045],
    "Cà Mau": [105.152, 9.176]
}

# 4 cấp quy mô GRDP năm 2024, đọc theo kích thước vòng tròn in trên Atlat GD tr.18
TIER_1 = ["Thành phố Hồ Chí Minh", "Hà Nội"]
TIER_2 = ["Phú Thọ", "Bắc Ninh", "Quảng Ninh", "Hải Phòng", "Ninh Bình", "Thanh Hoá", "Thành phố Đồng Nai", "Tây Ninh", "Lâm Đồng"]
TIER_4 = ["Cao Bằng", "Lạng Sơn", "Tuyên Quang", "Điện Biên", "Lai Châu", "Sơn La", "Huế"]

# Cơ cấu GRDP năm 2024 (%), thứ tự: nông-lâm-thuỷ sản, công nghiệp-xây dựng, dịch vụ, thuế sản phẩm.
# Atlat GD tr.18 chỉ in biểu đồ tròn, KHÔNG in số. Các số dưới đây được đo từ góc của từng hình quạt
# trên bản quét nên là số ước lượng: sai số khoảng 1-3 điểm phần trăm, lớn hơn ở các vòng tròn nhỏ.
# Cần số chính xác thì thay bằng số liệu Niên giám thống kê của từng tỉnh.
SECTOR_SHARES = {
    "Thành phố Hồ Chí Minh": [2, 38, 49, 11],
    "Hà Nội": [2, 22, 66, 10],
    "Thanh Hoá": [12, 53, 29, 6],
    "Ninh Bình": [11, 49, 32, 8],
    "Lâm Đồng": [34, 28, 34, 4],
    "Phú Thọ": [12, 47, 27, 14],
    "Tây Ninh": [16, 53, 26, 5],
    "Hải Phòng": [5, 56, 32, 7],
    "Quảng Ninh": [6, 50, 33, 11],
    "Bắc Ninh": [7, 71, 18, 4],
    "Thành phố Đồng Nai": [11, 59, 22, 8],
    "Cà Mau": [39, 23, 32, 6],
    "Hà Tĩnh": [13, 45, 33, 9],
    "Gia Lai": [27, 32, 37, 4],
    "Quảng Trị": [19, 30, 47, 4],
    "Khánh Hoà": [16, 37, 42, 5],
    "Đà Nẵng": [8, 24, 57, 11],
    "Lào Cai": [15, 39, 38, 8],
    "Quảng Ngãi": [18, 41, 28, 13],
    "An Giang": [38, 17, 39, 6],
    "Đắk Lắk": [35, 22, 40, 3],
    "Thái Nguyên": [12, 53, 31, 4],
    "Hưng Yên": [11, 59, 24, 6],
    "Nghệ An": [21, 33, 41, 5],
    "Đồng Tháp": [37, 25, 31, 7],
    "Cần Thơ": [23, 30, 40, 7],
    "Vĩnh Long": [34, 26, 35, 5],
    "Lai Châu": [11, 52, 30, 7],
    "Tuyên Quang": [28, 29, 36, 7],
    "Huế": [10, 32, 50, 8],
    "Sơn La": [22, 37, 33, 8],
    "Lạng Sơn": [21, 23, 54, 2],
    "Cao Bằng": [20, 20, 56, 4],
    "Điện Biên": [17, 18, 63, 2],
}
SHARE_NOTE = "Tỉ trọng ≈ ước lượng từ biểu đồ tròn Atlat GD, tr.18 (sai số khoảng 1-3 điểm %)"
SECTOR_STYLE = [
    ("Nông, lâm, thuỷ sản", "#10b981"),
    ("Công nghiệp - Xây dựng", "#f59e0b"),
    ("Dịch vụ", "#3b82f6"),
    ("Thuế sản phẩm", "#94a3b8"),
]


def sectors_of(name):
    shares = SECTOR_SHARES[name]
    if sum(shares) != 100:
        raise ValueError(f"Cơ cấu GRDP của {name} cộng lại bằng {sum(shares)}, phải bằng 100")
    return [{"name": n, "share": v, "color": c, "sector": n} for (n, c), v in zip(SECTOR_STYLE, shares)]


features = []
for index, (name, coords) in enumerate(CAPITALS.items(), start=1):
    if name in TIER_1:
        scale_tier = "tier_1"
        scale_desc = "Từ 1 000 nghìn tỉ đồng trở lên (Rất lớn)"
        radius_px = 24
    elif name in TIER_2:
        scale_tier = "tier_2"
        scale_desc = "Từ 300 đến dưới 1 000 nghìn tỉ đồng (Lớn)"
        radius_px = 18
    elif name in TIER_4:
        scale_tier = "tier_4"
        scale_desc = "Dưới 100 nghìn tỉ đồng (Nhỏ)"
        radius_px = 10
    else:
        scale_tier = "tier_3"
        scale_desc = "Từ 100 đến dưới 300 nghìn tỉ đồng (Vừa)"
        radius_px = 14

    feat = {
        "type": "Feature",
        "geometry": {
            "type": "Point",
            "coordinates": coords
        },
        "properties": {
            "name": name if name.startswith("Thành phố") else f"TTKT {name}",
            "province": name,
            "scale_tier": scale_tier,
            "scale_desc": scale_desc,
            "radius_px": radius_px,
            "sectors": sectors_of(name),
            "share_note": SHARE_NOTE,
            "source": "Atlat GD, tr.18 (Kinh tế chung)",
            "id": f"IND_{index:02d}"
        }
    }
    features.append(feat)

geojson = {
    "type": "FeatureCollection",
    "name": "industrial_centers_34",
    "features": features
}

with open('public/data/industrial_centers.geojson', 'w', encoding='utf-8') as f:
    json.dump(geojson, f, ensure_ascii=False, indent=2)

print(f"Generated {len(features)} economic centers in public/data/industrial_centers.geojson successfully!")

