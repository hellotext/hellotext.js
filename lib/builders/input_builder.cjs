"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.InputBuilder = void 0;
var _hellotext = _interopRequireDefault(require("../hellotext"));
function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { default: obj }; }
class InputBuilder {
  static build(data) {
    const article = document.createElement('article');
    const label = document.createElement('label');
    const input = data.choices ? this.buildSelect(data) : document.createElement('input');
    label.innerText = data.label;
    input.required = data.required;
    if (data.choices) {
      // Only a Text or Number property can offer choices, so the field always
      // saves to its property.
      input.name = input.id = `property_by_id[${data.property}]`;
      label.setAttribute('for', `property_by_id[${data.property}]`);
    } else if (['first_name', 'last_name'].includes(data.kind)) {
      input.placeholder = data.placeholder;
      input.type = 'text';
      input.id = input.name = data.kind;
      label.setAttribute('for', data.kind);
    } else {
      input.type = data.type;
      input.placeholder = data.placeholder;
      if (data.type === 'email') {
        input.id = input.name = 'email';
        label.setAttribute('for', 'email');
      } else if (input.type === 'tel') {
        input.id = input.name = 'phone';
        label.setAttribute('for', 'phone');
        input.value = `+${_hellotext.default.business.country.prefix}`;
        input.setAttribute('data-default-value', `+${_hellotext.default.business.country.prefix}`);
      } else {
        input.name = input.id = `property_by_id[${data.property}]`;
        label.setAttribute('for', `property_by_id[${data.property}]`);
      }
    }
    const main = document.createElement('main');
    main.appendChild(label);
    main.appendChild(input);
    article.appendChild(main);
    article.setAttribute('data-hellotext--form-target', 'inputContainer');
    input.setAttribute('data-hellotext--form-target', 'input');
    const errorContainer = document.createElement('div');
    errorContainer.setAttribute('data-error-container', '');
    article.appendChild(errorContainer);
    return article;
  }

  // A field the business turned into a list of choices, so every contact
  // saves one of the same few spellings. The placeholder becomes an empty first
  // option: it can't be picked again, and a required field stays invalid
  // until a real choice is made.
  //
  // The selection must be the `selected` attribute (`defaultSelected`), not the
  // `selected` property: Form#buildInputs can mount the fields through
  // outerHTML, which drops runtime state, and the reparsed select would then
  // start on the first real choice, valid and submitted without a pick.
  static buildSelect(data) {
    const select = document.createElement('select');
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = data.placeholder;
    placeholder.disabled = true;
    placeholder.defaultSelected = true;
    select.appendChild(placeholder);
    data.choices.forEach(choice => {
      const option = document.createElement('option');
      option.value = option.textContent = choice;
      select.appendChild(option);
    });
    return select;
  }
}
exports.InputBuilder = InputBuilder;