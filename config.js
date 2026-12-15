/* Menu data and SI conversion factors, copied from the reference Python app. */
(function(root){
 const config = {
  "units": {
    "MKS": {
      "labels": {
        "length": "m",
        "deflection": "mm",
        "force": "N",
        "moment": "N·m",
        "dist_load": "N/m",
        "E": "Pa",
        "stress": "MPa",
        "area": "m²",
        "inertia": "m⁴"
      },
      "factors": {
        "length": 1.0,
        "E": 1.0,
        "moment": 1.0,
        "dist_load": 1.0,
        "force": 1.0,
        "inertia": 1.0,
        "area": 1.0,
        "deflection": 0.001,
        "stress": 1000000.0
      }
    },
    "IPS": {
      "labels": {
        "length": "in",
        "deflection": "in",
        "force": "lbf",
        "moment": "lbf·in",
        "dist_load": "lbf/in",
        "E": "psi",
        "stress": "psi",
        "area": "in²",
        "inertia": "in⁴"
      },
      "factors": {
        "length": 0.0254,
        "E": 6894.76,
        "moment": 0.112985,
        "dist_load": 175.126,
        "force": 4.44822,
        "inertia": 4.162314255999999e-07,
        "area": 0.00064516,
        "deflection": 0.0254,
        "stress": 6894.76
      }
    },
    "CGS": {
      "labels": {
        "length": "cm",
        "deflection": "cm",
        "force": "dyne",
        "moment": "dyne·cm",
        "dist_load": "dyne/cm",
        "E": "dyne/cm²",
        "stress": "dyne/cm²",
        "area": "cm²",
        "inertia": "cm⁴"
      },
      "factors": {
        "length": 0.01,
        "E": 0.1,
        "moment": 1e-07,
        "dist_load": 0.1,
        "force": 1e-05,
        "inertia": 1e-08,
        "area": 0.0001,
        "deflection": 0.01,
        "stress": 0.1
      }
    }
  },
  "materials": [
    {
      "id": "steel",
      "label": "Structural steel",
      "E": 210000000000.0
    },
    {
      "id": "aluminium",
      "label": "Aluminium alloy",
      "E": 70000000000.0
    },
    {
      "id": "stainless",
      "label": "Stainless steel",
      "E": 190000000000.0
    },
    {
      "id": "titanium",
      "label": "Titanium alloy",
      "E": 120000000000.0
    },
    {
      "id": "copper",
      "label": "Copper",
      "E": 117000000000.0
    },
    {
      "id": "concrete",
      "label": "Concrete",
      "E": 30000000000.0
    },
    {
      "id": "wood",
      "label": "Wood (pine)",
      "E": 11000000000.0
    }
  ],
  "sections": [
    {
      "id": "circle",
      "label": "Circle (solid round bar)",
      "dims": [
        {
          "key": "r",
          "label": "Radius r",
          "value": 0.025,
          "hint": "Distance from the centre to the edge of the circle."
        }
      ]
    },
    {
      "id": "square",
      "label": "Square",
      "dims": [
        {
          "key": "a",
          "label": "Side a",
          "value": 0.05,
          "hint": "Length of each side of the square."
        }
      ]
    },
    {
      "id": "rectangle",
      "label": "Rectangle",
      "dims": [
        {
          "key": "b",
          "label": "Width b",
          "value": 0.04,
          "hint": "Horizontal size of the rectangle."
        },
        {
          "key": "h",
          "label": "Height h",
          "value": 0.08,
          "hint": "Vertical size of the rectangle."
        }
      ]
    },
    {
      "id": "tube",
      "label": "Hollow circle (pipe / tube)",
      "dims": [
        {
          "key": "R",
          "label": "Outer radius R",
          "value": 0.03,
          "hint": "Radius measured to the outside surface of the pipe."
        },
        {
          "key": "t",
          "label": "Wall thickness t",
          "value": 0.004,
          "hint": "Thickness of the pipe wall. Must be less than R."
        }
      ]
    },
    {
      "id": "box",
      "label": "Hollow rectangle (box section)",
      "dims": [
        {
          "key": "b",
          "label": "Width b",
          "value": 0.05,
          "hint": "Outside width of the box."
        },
        {
          "key": "h",
          "label": "Height h",
          "value": 0.08,
          "hint": "Outside height of the box."
        },
        {
          "key": "t",
          "label": "Wall thickness t",
          "value": 0.005,
          "hint": "Thickness of the box walls."
        }
      ]
    },
    {
      "id": "ibeam",
      "label": "I-beam",
      "dims": [
        {
          "key": "h",
          "label": "Height h",
          "value": 0.1,
          "hint": "Total height, top of the upper flange to bottom of the lower flange."
        },
        {
          "key": "b",
          "label": "Flange width b",
          "value": 0.06,
          "hint": "Width of the top and bottom flanges."
        },
        {
          "key": "tw",
          "label": "Web thickness tw",
          "value": 0.006,
          "hint": "Thickness of the vertical middle plate (the web)."
        },
        {
          "key": "tf",
          "label": "Flange thickness tf",
          "value": 0.008,
          "hint": "Thickness of the top and bottom plates (the flanges)."
        }
      ]
    },
    {
      "id": "tsection",
      "label": "T-section",
      "dims": [
        {
          "key": "h",
          "label": "Height h",
          "value": 0.08,
          "hint": "Total height of the T."
        },
        {
          "key": "b",
          "label": "Flange width b",
          "value": 0.08,
          "hint": "Width of the top bar of the T."
        },
        {
          "key": "tw",
          "label": "Web thickness tw",
          "value": 0.008,
          "hint": "Thickness of the vertical stem."
        },
        {
          "key": "tf",
          "label": "Flange thickness tf",
          "value": 0.01,
          "hint": "Thickness of the top bar."
        }
      ]
    },
    {
      "id": "channel",
      "label": "C-channel",
      "dims": [
        {
          "key": "h",
          "label": "Height h",
          "value": 0.1,
          "hint": "Total height of the channel."
        },
        {
          "key": "b",
          "label": "Flange width b",
          "value": 0.05,
          "hint": "How far the top and bottom flanges stick out."
        },
        {
          "key": "tw",
          "label": "Web thickness tw",
          "value": 0.006,
          "hint": "Thickness of the vertical back plate."
        },
        {
          "key": "tf",
          "label": "Flange thickness tf",
          "value": 0.008,
          "hint": "Thickness of the top and bottom flanges."
        }
      ]
    },
    {
      "id": "angle",
      "label": "L-angle",
      "dims": [
        {
          "key": "b",
          "label": "Leg width b",
          "value": 0.06,
          "hint": "Length of the horizontal leg."
        },
        {
          "key": "h",
          "label": "Leg height h",
          "value": 0.06,
          "hint": "Length of the vertical leg."
        },
        {
          "key": "t",
          "label": "Thickness t",
          "value": 0.006,
          "hint": "Thickness of both legs."
        }
      ]
    }
  ],
  "limits": {
    "P": 1000.0,
    "w": 2000.0,
    "M": 0.0,
    "F": 0.0
  }
};
 if(typeof module !== "undefined" && module.exports) module.exports=config;
 else root.BeamConfig=config;
})(globalThis);
