/* LeseBrücke V3 Modular Story & Category Shelf Registry (100% file:// Offline Safe) */
(function (global) {
  const builtInStories = [];

  // Scalable Shelf Categories — Ready for future texts (empty categories stay visible & clean)
  const categories = [
    { id: "daily",         icon: "🌆", labelAr: "نصوص حياتية وقصص يومية",  descAr: "مواقف يومية وحوارات واقعية" },
    { id: "reflective",    icon: "🧠", labelAr: "نصوص فكرية ونفسية",       descAr: "تأملات في الذات والعادات والإنسان" },
    { id: "philosophical", icon: "🏛️", labelAr: "نصوص فلسفية",             descAr: "أفكار فلسفية وتساؤلات وجودية" },
    { id: "scientific",    icon: "🔬", labelAr: "نصوص علمية ومعرفية",      descAr: "علوم، طب، تكنولوجيا واكتشافات" },
    { id: "literary",      icon: "📜", labelAr: "نصوص أدبية وتاريخية",     descAr: "مقتطفات أدبية وشخصيات وتاريخ" },
    { id: "professional",  icon: "💼", labelAr: "نصوص مهنية وعملية",       descAr: "بيئة العمل، التواصل والمهارات" }
  ];

  global.LeseBrueckeRegistry = {
    register(story) {
      if (!story || !story.id) return;
      const idx = builtInStories.findIndex((s) => s.id === story.id);
      if (idx >= 0) builtInStories[idx] = story;
      else builtInStories.push(story);
    },
    getBuiltInStories() {
      return builtInStories.slice().sort((a, b) => (a.order || 999) - (b.order || 999));
    },
    getCategories() {
      return categories.slice();
    },
    getCategoryById(catId) {
      return categories.find((c) => c.id === catId) || categories[0];
    }
  };
})(window);
