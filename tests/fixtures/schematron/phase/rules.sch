<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron" defaultPhase="quick">
  <phase id="quick">
    <active pattern="basic"/>
  </phase>
  <phase id="full">
    <active pattern="basic"/>
    <active pattern="strict"/>
  </phase>
  <pattern id="basic">
    <rule context="chapter">
      <assert test="@title">A chapter needs a title.</assert>
    </rule>
  </pattern>
  <pattern id="strict">
    <rule context="chapter">
      <assert test="@n">A chapter needs @n (strict phase only).</assert>
    </rule>
  </pattern>
</schema>
