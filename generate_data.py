import json
import numpy as np

def create_tree_polygon(radius_mm=150, ovality=0.05, roughness=0.02, num_points=120, seed=42):
    np.random.seed(seed)
    angles = np.linspace(0, 2 * np.pi, num_points, endpoint=False)
    
    # Leichte Unregelmäßigkeit (Wachstumsringe / Astansätze simulieren)
    noise = (
        np.sin(3 * angles + np.random.uniform(0, 2*np.pi)) * roughness * radius_mm +
        np.cos(5 * angles + np.random.uniform(0, 2*np.pi)) * (roughness * 0.6) * radius_mm +
        np.random.normal(0, roughness * 0.3 * radius_mm, size=num_points)
    )
    
    rx = radius_mm * (1 + ovality) + noise
    ry = radius_mm * (1 - ovality) + noise
    
    x = rx * np.cos(angles)
    y = ry * np.sin(angles)
    
    return list(zip(x.tolist(), y.tolist()))

def generate_sample_trees():
    trees = [
        {
            "id": "BAUM-01",
            "name": "Fichte Standard (Ø ~300 mm)",
            "bark_thickness_mm": 12.0,
            "points": create_tree_polygon(radius_mm=150, ovality=0.03, roughness=0.015, seed=10)
        },
        {
            "id": "BAUM-02",
            "name": "Kiefer Oval (Ø ~340 mm)",
            "bark_thickness_mm": 18.0,
            "points": create_tree_polygon(radius_mm=170, ovality=0.12, roughness=0.025, seed=22)
        },
        {
            "id": "BAUM-03",
            "name": "Tanne Stark (Ø ~400 mm)",
            "bark_thickness_mm": 15.0,
            "points": create_tree_polygon(radius_mm=200, ovality=0.06, roughness=0.03, seed=35)
        }
    ]
    
    with open("baeume.json", "w", encoding="utf-8") as f:
        json.dump(trees, f, indent=2)
    print("baeume.json erfolgreich erstellt!")

if __name__ == "__main__":
    generate_sample_trees()