import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import "./template-category-select.css";

const OPTION_HEIGHT = 36;
const MENU_PADDING = 8;
const MENU_GAP = 6;
const VIEWPORT_GAP = 8;
const MAX_MENU_HEIGHT = 320;

function wrapIndex(index, count) {
  return (index + count) % count;
}

function optionId(listboxId, category) {
  return category ? `${listboxId}-option-${category.id}` : undefined;
}

export default function TemplateCategorySelect({
  categories,
  value,
  onChange,
  disabled = false,
  ariaLabel,
}) {
  const generatedId = useId();
  const listboxId = `template-category-listbox-${generatedId}`;
  const triggerRef = useRef(null);
  const listboxRef = useRef(null);
  const typeaheadRef = useRef("");
  const typeaheadTimeoutRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState(null);

  const selectedIndex = useMemo(
    () => Math.max(0, categories.findIndex((category) => category.id === value)),
    [categories, value],
  );
  const selectedCategory = categories[selectedIndex];

  function getMenuPosition() {
    const trigger = triggerRef.current;
    if (!trigger) return null;

    const bounds = trigger.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(Math.max(bounds.width, 220), viewportWidth - VIEWPORT_GAP * 2);
    const left = Math.min(
      Math.max(VIEWPORT_GAP, bounds.left),
      viewportWidth - width - VIEWPORT_GAP,
    );
    const availableBelow = Math.max(0, viewportHeight - bounds.bottom - MENU_GAP - VIEWPORT_GAP);
    const availableAbove = Math.max(0, bounds.top - MENU_GAP - VIEWPORT_GAP);
    const placement = availableBelow >= Math.min(MAX_MENU_HEIGHT, categories.length * OPTION_HEIGHT + MENU_PADDING)
      || availableBelow >= availableAbove
      ? "below"
      : "above";
    const availableHeight = placement === "below" ? availableBelow : availableAbove;
    const maxHeight = Math.min(
      MAX_MENU_HEIGHT,
      availableHeight,
      Math.max(0, viewportHeight - VIEWPORT_GAP * 2),
    );
    const contentHeight = Math.min(categories.length * OPTION_HEIGHT + MENU_PADDING, maxHeight);
    const top = placement === "below"
      ? bounds.bottom + MENU_GAP
      : bounds.top - MENU_GAP - contentHeight;

    return { top, left, width, maxHeight };
  }

  function openMenu(index = selectedIndex) {
    if (disabled || !categories.length) return;
    setActiveIndex(Math.max(0, Math.min(index, categories.length - 1)));
    setPosition(getMenuPosition());
    setOpen(true);
  }

  function closeMenu() {
    setOpen(false);
    setPosition(null);
    typeaheadRef.current = "";
    if (typeaheadTimeoutRef.current) {
      window.clearTimeout(typeaheadTimeoutRef.current);
      typeaheadTimeoutRef.current = null;
    }
  }

  function selectCategory(index) {
    const category = categories[index];
    if (!category || category.id === value) {
      closeMenu();
      return;
    }
    onChange(category.id);
    closeMenu();
  }

  function moveActiveIndex(offset) {
    setActiveIndex((current) => wrapIndex(current + offset, categories.length));
  }

  function findTypeaheadMatch(character) {
    const previousQuery = typeaheadRef.current;
    const repeatedCharacter = previousQuery && [...previousQuery].every((value) => value === character.toLocaleLowerCase());
    const query = repeatedCharacter
      ? character.toLocaleLowerCase()
      : `${previousQuery}${character}`.toLocaleLowerCase();
    typeaheadRef.current = query;
    if (typeaheadTimeoutRef.current) window.clearTimeout(typeaheadTimeoutRef.current);
    typeaheadTimeoutRef.current = window.setTimeout(() => {
      typeaheadRef.current = "";
      typeaheadTimeoutRef.current = null;
    }, 700);

    const startIndex = open ? activeIndex + 1 : selectedIndex;
    for (let offset = 0; offset < categories.length; offset += 1) {
      const index = (startIndex + offset) % categories.length;
      if (categories[index].label.toLocaleLowerCase().startsWith(query)) return index;
    }
    return -1;
  }

  function handleKeyDown(event) {
    if (disabled || !categories.length) return;

    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        openMenu(selectedIndex);
      } else if (event.key === "Home") {
        event.preventDefault();
        selectCategory(0);
      } else if (event.key === "End") {
        event.preventDefault();
        selectCategory(categories.length - 1);
      } else if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
        const match = findTypeaheadMatch(event.key);
        if (match >= 0) selectCategory(match);
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActiveIndex(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActiveIndex(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(categories.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectCategory(activeIndex);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
    } else if (event.key === "Tab") {
      closeMenu();
    } else if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const match = findTypeaheadMatch(event.key);
      if (match >= 0) setActiveIndex(match);
    }
  }

  useEffect(() => {
    if (!open) return undefined;

    const handlePointerDown = (event) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !triggerRef.current?.contains(target) &&
        !listboxRef.current?.contains(target)
      ) {
        closeMenu();
      }
    };
    const updatePosition = () => {
      const nextPosition = getMenuPosition();
      if (!nextPosition) {
        closeMenu();
        return;
      }
      setPosition(nextPosition);
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, categories.length]);

  useEffect(() => {
    if (disabled && open) closeMenu();
  }, [disabled, open]);

  useLayoutEffect(() => {
    if (!open || !listboxRef.current) return;
    document.getElementById(optionId(listboxId, categories[activeIndex]))
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, categories, listboxId, open]);

  useEffect(() => () => {
    if (typeaheadTimeoutRef.current) window.clearTimeout(typeaheadTimeoutRef.current);
  }, []);

  return (
    <div className={`template-category-select ${disabled ? "is-disabled" : ""}`}>
      <span className="template-category-select__label" aria-hidden="true">归类</span>
      <button
        ref={triggerRef}
        type="button"
        className="template-category-select__trigger"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open ? optionId(listboxId, categories[activeIndex]) : undefined}
        aria-disabled={disabled}
        disabled={disabled}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className="template-category-select__value">{selectedCategory?.label || "待整理"}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>

      {open && position && createPortal(
        <div
          ref={listboxRef}
          id={listboxId}
          className="template-category-select__listbox"
          role="listbox"
          aria-label={ariaLabel}
          style={position}
        >
          {categories.map((category, index) => {
            const selected = category.id === value;
            const active = index === activeIndex;
            return (
              <div
                id={optionId(listboxId, category)}
                key={category.id}
                className={`template-category-select__option ${selected ? "is-selected" : ""} ${active ? "is-active" : ""}`}
                role="option"
                aria-selected={selected}
                onPointerMove={(event) => {
                  if (event.pointerType === "mouse") setActiveIndex(index);
                }}
                onClick={() => selectCategory(index)}
              >
                <span className="template-category-select__option-label" title={category.label}>{category.label}</span>
                {selected && <Check size={15} aria-hidden="true" />}
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}
