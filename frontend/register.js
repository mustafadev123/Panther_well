// register page: shows the licence fields only when someone signs up as a therapist

var license_fields = document.querySelector('#license_fields');
var state_select = document.querySelector('#license_state');

// the US states (plus DC) that issue licences, the same list the server accepts
var STATES = ['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA',
  'ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
  'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'];

state_select.innerHTML = STATES.map(function (s) {
  return '<option value="' + s + '"' + (s === 'GA' ? ' selected' : '') + '>' + s + '</option>';
}).join('');

// a disabled fieldset is skipped by the browser's checks and is not sent, so students never need to fill it in
function show_license_fields() {
  var picked = document.querySelector('input[name=account_type]:checked');
  var therapist = picked && picked.value === 'therapist';
  license_fields.hidden = !therapist;
  license_fields.disabled = !therapist;
}

document.querySelectorAll('input[name=account_type]').forEach(function (radio) {
  radio.addEventListener('change', show_license_fields);
});
show_license_fields(); // the browser may remember "therapist" after going back
