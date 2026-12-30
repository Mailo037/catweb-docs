/**
 * Example documents that come with the app, so that it also works offline and from file://.
 */

export const PRELOADED_SAMPLES = {
  minimal_site: {
    "favicon": "16944769468",
    "title": "Minimal CatWeb Site",
    "background": "#0f0f11",
    "thumbnail_id": "16944769468",
    "thumbnail": "rbxassetid://16944769468",
    "webcontent": [
      {
        "class": "Frame",
        "globalid": "nb",
        "alias": "navbar",
        "size": "{1,0},{0,56}",
        "position": "{0,0},{0,0}",
        "background_color": "#18181b",
        "background_transparency": "0",
        "z_index": "10",
        "children": [
          { "class": "UIStroke", "globalid": "ns", "stroke_color": "#27272a", "stroke_thickness": "1", "stroke_transparency": "0" },
          { "class": "UIPadding", "globalid": "np", "top": "0,0", "bottom": "0,0", "left": "0,20", "right": "0,20" },
          { "class": "UIListLayout", "globalid": "nl", "direction": "Horizontal", "alignment_vertical": "Center", "padding": "0,16", "sort": "LayoutOrder" },
          { "class": "ImageLabel", "globalid": "nlo", "alias": "nav_logo", "size": "{0,32},{0,32}", "order": "1", "image_id": "128490289676597", "image": "rbxassetid://128490289676597", "image_color": "#ffffff", "background_transparency": "1" },
          { "class": "TextLabel", "globalid": "nt", "alias": "nav_title", "size": "{0,120},{1,0}", "order": "2", "text": "CatWeb", "font": "GothamBold", "font_size": "18", "font_color": "#ffffff", "align_x": "Left", "align_y": "Center", "background_transparency": "1" },
          { "class": "Frame", "globalid": "nsp", "alias": "nav_spacer", "size": "{0,0},{0,0}", "order": "3", "background_transparency": "1", "children": [{ "class": "UIFlexItem", "globalid": "nfi", "flex_mode": "Fill", "grow_ratio": "1" }] },
          { "class": "TextButton?link", "globalid": "nbl", "alias": "nav_docs_btn", "size": "{0,80},{0,36}", "order": "4", "text": "Docs", "font": "Gotham", "font_size": "14", "font_color": "#a1a1aa", "background_color": "#27272a", "auto_color": "true", "href": "docs.rbx", "children": [{ "class": "UICorner", "globalid": "nbc", "radius": "0,6" }] }
        ]
      },
      {
        "class": "ScrollingFrame",
        "globalid": "bd",
        "alias": "body",
        "size": "{1,0},{1,-56}",
        "position": "{0,0},{0,56}",
        "canvassize": "auto_y",
        "background_transparency": "1",
        "scrollbar_thickness": "6",
        "scrollbar_color": "#3f3f46",
        "children": [
          { "class": "UIPadding", "globalid": "bp", "top": "0,32", "bottom": "0,48", "left": "0,32", "right": "0,32" },
          { "class": "UIListLayout", "globalid": "bl", "direction": "Vertical", "alignment_horizontal": "Center", "padding": "0,24", "sort": "LayoutOrder" },
          {
            "class": "Frame", "globalid": "hr", "alias": "hero", "size": "{0,680},{0,180}", "order": "1", "background_color": "#18181b", "background_transparency": "0",
            "children": [
              { "class": "UICorner", "globalid": "hc", "radius": "0,12" },
              { "class": "UIStroke", "globalid": "hs", "stroke_color": "#27272a", "stroke_thickness": "1", "stroke_transparency": "0" },
              { "class": "UIPadding", "globalid": "hp", "top": "0,28", "bottom": "0,28", "left": "0,32", "right": "0,32" },
              { "class": "UIListLayout", "globalid": "hl", "direction": "Vertical", "padding": "0,10", "sort": "LayoutOrder" },
              { "class": "TextLabel", "globalid": "ht", "alias": "hero_title", "size": "{1,0},{0,36}", "order": "1", "text": "Welcome to CatWeb", "font": "GothamBold", "font_size": "28", "font_color": "#ffffff", "align_x": "Left", "align_y": "Center", "background_transparency": "1" },
              { "class": "TextLabel", "globalid": "hd", "alias": "hero_desc", "size": "{1,0},{0,44}", "order": "2", "text": "A minimal, clean 2D website template built for the simulated Roblox browser.", "font": "Gotham", "font_size": "14", "font_color": "#a1a1aa", "align_x": "Left", "align_y": "Top", "wrap": "true", "background_transparency": "1" }
            ]
          }
        ]
      }
    ]
  },

  interactive_counter: {
    "favicon": "16944769468",
    "title": "Interactive Counter",
    "background": "#0f0f11",
    "thumbnail_id": "16944769468",
    "thumbnail": "rbxassetid://16944769468",
    "webcontent": [
      {
        "class": "Frame", "globalid": "rt", "alias": "root", "size": "{1,0},{1,0}", "position": "{0,0},{0,0}", "background_color": "#0f0f11", "background_transparency": "0",
        "children": [
          { "class": "UIPadding", "globalid": "rp", "top": "0,24", "bottom": "0,24", "left": "0,24", "right": "0,24" },
          { "class": "UIListLayout", "globalid": "rl", "direction": "Vertical", "alignment_horizontal": "Center", "alignment_vertical": "Center", "padding": "0,16" },
          {
            "class": "Frame", "globalid": "cd", "alias": "counter_card", "size": "{0,380},{0,340}", "background_color": "#18181b", "background_transparency": "0",
            "children": [
              { "class": "UICorner", "globalid": "cc", "radius": "0,16" },
              { "class": "UIStroke", "globalid": "cs", "stroke_color": "#27272a", "stroke_thickness": "1", "stroke_transparency": "0" },
              { "class": "UIPadding", "globalid": "cp", "top": "0,28", "bottom": "0,28", "left": "0,28", "right": "0,28" },
              { "class": "UIListLayout", "globalid": "cl", "direction": "Vertical", "padding": "0,16", "sort": "LayoutOrder", "alignment_horizontal": "Center", "alignment_vertical": "Center" },
              { "class": "TextLabel", "globalid": "ch", "alias": "card_title", "size": "{1,0},{0,28}", "order": "1", "text": "CatWeb Counter", "font": "GothamBold", "font_size": "20", "font_color": "#ffffff", "align_x": "Center", "align_y": "Center", "background_transparency": "1" },
              {
                "class": "Frame", "globalid": "df", "alias": "display_box", "size": "{1,0},{0,72}", "order": "2", "background_color": "#09090b", "background_transparency": "0",
                "children": [
                  { "class": "UICorner", "globalid": "dc", "radius": "0,8" },
                  { "class": "UIStroke", "globalid": "ds", "stroke_color": "#27272a", "stroke_thickness": "1", "stroke_transparency": "0" },
                  { "class": "TextLabel", "globalid": "cnt", "alias": "count_label", "size": "{1,0},{1,0}", "position": "{0,0},{0,0}", "text": "Count: 0", "font": "GothamBold", "font_size": "32", "font_color": "#3b82f6", "align_x": "Center", "align_y": "Center", "background_transparency": "1" }
                ]
              },
              {
                "class": "TextButton", "globalid": "btn", "alias": "click_btn", "size": "{1,0},{0,48}", "order": "3", "text": "Click to Count (+1)", "font": "GothamBold", "font_size": "16", "font_color": "#ffffff", "background_color": "#2563eb", "auto_color": "true",
                "children": [
                  { "class": "UICorner", "globalid": "bc", "radius": "0,8" },
                  { "class": "UIPadding", "globalid": "bp", "top": "0,10", "bottom": "0,10", "left": "0,20", "right": "0,20" }
                ]
              },
              {
                "class": "TextButton", "globalid": "rst", "alias": "reset_btn", "size": "{1,0},{0,38}", "order": "4", "text": "Reset Counter", "font": "Gotham", "font_size": "14", "font_color": "#a1a1aa", "background_color": "#27272a", "auto_color": "true",
                "children": [
                  { "class": "UICorner", "globalid": "rc", "radius": "0,6" },
                  { "class": "UIPadding", "globalid": "rbp", "top": "0,8", "bottom": "0,8", "left": "0,16", "right": "0,16" }
                ]
              }
            ]
          },
          {
            "class": "script", "globalid": "sc1", "alias": "counter_logic", "enabled": "true",
            "content": [
              {
                "id": "0", "globalid": "ev0", "text": ["When website loaded..."],
                "actions": [
                  { "id": "11", "globalid": "ac0", "text": ["Set", {"value":"count","t":"string","l":"variable"}, "to", {"value":"0","t":"string","l":"any"}] }
                ]
              },
              {
                "id": "1", "globalid": "ev1", "text": ["When", {"value":"btn","t":"object","l":"button"}, "pressed..."],
                "actions": [
                  { "id": "12", "globalid": "ac1", "text": ["Increase", {"value":"count","t":"string","l":"variable"}, "by", {"value":"1","t":"string","l":"any"}] },
                  { "id": "31", "globalid": "ac2", "text": ["Set", {"value":"Text","t":"string","l":"property"}, "of", {"value":"cnt","t":"object"}, "to", {"value":"Count: {count}","t":"any"}] },
                  { "id": "5", "globalid": "ac3", "text": ["Play audio", {"value":"88442833509532","t":"string","l":"id","assetbrowser":"audio"}, "→", {"value":"","t":"string","l":"variable?"}] },
                  { "id": "18", "globalid": "ac4", "text": ["If", {"value":"{count}","t":"string","l":"any"}, "is equal to", {"value":"10","t":"string","l":"any"}] },
                  { "id": "31", "globalid": "ac5", "text": ["Set", {"value":"Text","t":"string","l":"property"}, "of", {"value":"cnt","t":"object"}, "to", {"value":"Goal reached: {count}!","t":"any"}] },
                  { "id": "5", "globalid": "ac6", "text": ["Play audio", {"value":"136211732441165","t":"string","l":"id","assetbrowser":"audio"}, "→", {"value":"","t":"string","l":"variable?"}] },
                  { "id": "25", "globalid": "ac7", "text": ["end"] }
                ]
              },
              {
                "id": "1", "globalid": "ev2", "text": ["When", {"value":"rst","t":"object","l":"button"}, "pressed..."],
                "actions": [
                  { "id": "11", "globalid": "ac8", "text": ["Set", {"value":"count","t":"string","l":"variable"}, "to", {"value":"0","t":"string","l":"any"}] },
                  { "id": "31", "globalid": "ac9", "text": ["Set", {"value":"Text","t":"string","l":"property"}, "of", {"value":"cnt","t":"object"}, "to", {"value":"Count: 0","t":"any"}] },
                  { "id": "5", "globalid": "aca", "text": ["Play audio", {"value":"88442833509532","t":"string","l":"id","assetbrowser":"audio"}, "→", {"value":"","t":"string","l":"variable?"}] }
                ]
              }
            ]
          }
        ]
      }
    ]
  },

  user_snippet: [
    {
      "class": "Frame", "globalid": "P+", "alias": "user_card", "size": "{0,320},{0,420}", "position": "{0.5,-160},{0.5,-210}", "background_color": "#1c1c1f",
      "children": [
        { "class": "UICorner", "globalid": "\\4", "radius": "0,14" },
        { "class": "UIStroke", "globalid": " i", "stroke_color": "#2c2c30", "stroke_thickness": "1" },
        { "class": "UIGradient", "globalid": "*w", "rotation": "45", "color": [ { "time": 0, "color": "#222226" }, { "time": 1, "color": "#18181b" } ] },
        { "class": "UIPadding", "globalid": "e|", "top": "0,20", "bottom": "0,20", "left": "0,20", "right": "0,20" },
        { "class": "UIListLayout", "globalid": "K}", "direction": "Vertical", "alignment_horizontal": "Center", "padding": "0,14", "sort": "LayoutOrder" },
        { "class": "ImageLabel", "globalid": "av", "alias": "avatar", "size": "{0,80},{0,80}", "order": "1", "image_id": "117017076630548", "children": [{ "class": "UICorner", "globalid": "ac", "radius": "1,0" }] },
        { "class": "TextLabel", "globalid": "nm", "alias": "user_name", "size": "{1,0},{0,24}", "order": "2", "text": "Player One", "font": "GothamBold", "font_size": "18", "font_color": "#ffffff", "align_x": "Center", "background_transparency": "1" },
        { "class": "TextButton?link", "globalid": "lb", "alias": "profile_link", "size": "{1,0},{0,36}", "order": "3", "text": "View Profile", "href": "profile.rbx", "children": [{ "class": "UICorner", "globalid": "lc", "radius": "0,6" }] },
        { "class": "TextButton?transfer", "globalid": "tb", "alias": "tip_btn", "size": "{1,0},{0,36}", "order": "4", "text": "Tip Player (10 R$)", "robux_amount": "10", "children": [{ "class": "UICorner", "globalid": "tc", "radius": "0,6" }] },
        { "class": "ImageButton?avataritem", "globalid": "ib", "alias": "item_btn", "size": "{0,36},{0,36}", "order": "5", "image_id": "73775766036081", "product": "12345678" }
      ]
    }
  ],

  valid_snippet: [
    {
      "class": "Frame", "globalid": "c1", "alias": "card", "size": "{0,300},{0,180}", "position": "{0.5,-150},{0.5,-90}", "background_color": "#1e293b",
      "children": [
        { "class": "UICorner", "globalid": "c2", "radius": "0,12" },
        { "class": "UIStroke", "globalid": "c3", "stroke_color": "#334155", "stroke_thickness": "1" },
        { "class": "TextLabel", "globalid": "c4", "alias": "label", "size": "{1,0},{1,0}", "text": "Component Snippet", "font_size": "20", "font_color": "#ffffff", "align_x": "Center", "align_y": "Center", "background_transparency": "1" }
      ]
    }
  ],

  invalid_examples: [
    {
      "class": "Frame",
      "globalid": "c1",
      "size": "0,300,0,180",
      "background_color": "2563eb",
      "visible": true,
      "layout_order": "1",
      "children": [
        { "class": "UICorner", "globalid": "c1", "radius": "0,12" },
        { "class": "TextLabel", "globalid": "c2", "order": 2, "text": "Invalid", "font_size": "16" }
      ]
    },
    {
      "class": "script",
      "globalid": "sc1",
      "content": [
        {
          "id": "1",
          "globalid": "invalid_long_id",
          "text": ["When", { "value": "btn", "t": "object" }, "pressed..."],
          "actions": [
            {
              "id": "18",
              "globalid": "a1",
              "text": ["If", { "value": "1", "t": "string", "l": "any" }, "is equal to", { "value": "1", "t": "string", "l": "any" }],
              "actions": [
                { "id": "31", "globalid": "a2", "text": ["Set", { "value": "InvalidProperty", "t": "string", "l": "property" }, "of", { "value": "missing_obj", "t": "object" }, "to", { "value": "val", "t": "any" }] }
              ]
            },
            {
              "id": "24",
              "globalid": "a3",
              "text": ["Wait", { "value": "1", "t": "number" }, "seconds"]
            }
          ]
        }
      ]
    }
  ]
};

/** How the list of examples calls them. */
export const SAMPLE_NAMES = {
  interactive_counter: { name: 'Interactive counter', hint: 'A button, a number and a script' },
  minimal_site: { name: 'Small site', hint: 'Navigation bar and a page that scrolls' },
  user_snippet: { name: 'Snippet', hint: 'A component without a site around it' },
  valid_snippet: { name: 'Snippet with a script', hint: 'What an AI sends back' },
  invalid_examples: { name: 'Site with mistakes', hint: 'Shows how problems are reported' }
};
